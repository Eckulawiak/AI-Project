// What a student picked for resume generation (REQ-RES-1): courses,
// saved projects, research, work experience and activities, and career
// goals. The browser sends only ids and goal
// text; the course skills and project details are looked up here, so the
// AI prompt is built from data the server controls.
import { supabase } from "../Database/supabaseClient.js";
import { getMappingsForCourseIds } from "./CourseSkillMappingModel.js";
import { getProjectsByIds } from "./StudentProjectsModel.js";
import { getResearchByIds } from "./StudentResearchModel.js";
import { activityStore, experienceStore } from "./StudentExperienceModel.js";
import type { ResumeEntry } from "./ResumeEntriesModel.js";
import { redactSensitive } from "../Utils/aiSafety.js";

export type GenerationMode = "skills" | "talkingPoints";

export const RESUME_LIMITS = {
  maxCourses: 30,
  maxProjects: 10,
  maxResearch: 10,
  maxExperience: 10,
  maxActivities: 10,
  maxGoals: 3,
  goal: 150, // same limit as the career goal on the assessment profile
  instructions: 200, // the student's own wording request on a regenerate
};

export type ResumeRequest = {
  mode: GenerationMode;
  courseIds: number[];
  projectIds: number[];
  researchIds: number[];
  experienceIds: number[];
  activityIds: number[];
  careerGoals: string[];
  // how the student wants it written, e.g. "shorter, focus on teamwork";
  // only sent when regenerating one section or bullet
  instructions?: string;
};

// One headed section of the AI output. The label is the header the AI is
// told to use, so the frontend can tell which course or project each
// group of bullets belongs to.
export type ResumeSection =
  | { kind: "course"; label: string; courseId: number; courseCode: string; courseName: string }
  | { kind: "project"; label: string; projectId: number; title: string }
  | { kind: "research"; label: string; researchId: number; title: string }
  | { kind: "experience"; label: string; experienceId: number; title: string }
  | { kind: "activity"; label: string; activityId: number; title: string };

type CourseBlock = { label: string; skills: string[] };
export type EntryBlock = {
  label: string;
  // employer for a job, the student's role for an activity, otherwise the
  // organization the project or research was for
  organization?: string | null;
  description: string | null;
  results?: string | null;
  skills: string[];
};

export type ResumeInput = {
  courses: CourseBlock[];
  projects: EntryBlock[];
  research?: EntryBlock[];
  experience?: EntryBlock[];
  activities?: EntryBlock[];
  careerGoals: string[];
  sections: ResumeSection[];
};

const idList = (value: unknown, max: number, what: string) => {
  if (value == null) return { ids: [] as number[] };
  if (!Array.isArray(value)) return { error: `${what} must be a list.` };
  const ids = [...new Set(value.map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n <= 0))
    return { error: `${what} contains an invalid id.` };
  if (ids.length > max) return { error: `Pick up to ${max} ${what.toLowerCase()}.` };
  return { ids };
};

export function parseResumeRequest(
  body: unknown,
): { request: ResumeRequest } | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const mode: GenerationMode = b.mode === "talkingPoints" ? "talkingPoints" : "skills";

  const courses = idList(b.courseIds, RESUME_LIMITS.maxCourses, "Classes");
  if ("error" in courses) return { error: courses.error! };
  const projects = idList(b.projectIds, RESUME_LIMITS.maxProjects, "Projects");
  if ("error" in projects) return { error: projects.error! };
  const research = idList(b.researchIds, RESUME_LIMITS.maxResearch, "Research");
  if ("error" in research) return { error: research.error! };
  const experience = idList(b.experienceIds, RESUME_LIMITS.maxExperience, "Jobs");
  if ("error" in experience) return { error: experience.error! };
  const activities = idList(b.activityIds, RESUME_LIMITS.maxActivities, "Activities");
  if ("error" in activities) return { error: activities.error! };

  const rawGoals = b.careerGoals ?? [];
  if (!Array.isArray(rawGoals) || rawGoals.some((g) => typeof g !== "string"))
    return { error: "Career goals must be a list of text." };
  const careerGoals = [
    ...new Set((rawGoals as string[]).map((g) => g.trim().replace(/\s+/g, " ")).filter(Boolean)),
  ];
  if (careerGoals.length > RESUME_LIMITS.maxGoals)
    return { error: `Enter up to ${RESUME_LIMITS.maxGoals} career goals.` };
  if (careerGoals.some((g) => g.length > RESUME_LIMITS.goal))
    return { error: `Keep each career goal under ${RESUME_LIMITS.goal} characters.` };

  if (
    courses.ids!.length === 0 &&
    projects.ids!.length === 0 &&
    research.ids!.length === 0 &&
    experience.ids!.length === 0 &&
    activities.ids!.length === 0
  )
    return { error: "Select at least one class, project, research, job or activity." };

  if (b.instructions != null && typeof b.instructions !== "string")
    return { error: "Instructions must be text." };
  const rawInstructions = String(b.instructions ?? "").replace(/\s+/g, " ").trim();
  if (rawInstructions.length > RESUME_LIMITS.instructions)
    return {
      error: `Keep your instructions under ${RESUME_LIMITS.instructions} characters.`,
    };
  // grades and personal identifiers are removed like any other student text
  const instructions = redactSensitive(rawInstructions);

  return {
    request: {
      mode,
      courseIds: courses.ids!,
      projectIds: projects.ids!,
      researchIds: research.ids!,
      experienceIds: experience.ids!,
      activityIds: activities.ids!,
      careerGoals,
      ...(instructions ? { instructions } : {}),
    },
  };
}

// Header text the AI can repeat back exactly: letters, digits, spaces and
// a few safe symbols, no colons or newlines.
const toLabel = (text: string) =>
  text.replace(/[^A-Za-z0-9 &+#.\-/]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

// Free text bound for the AI, on one line, with grades and personal
// identifiers removed (REQ-RES-8).
const oneLine = (text: string) => redactSensitive(text.replace(/\s+/g, " ").trim());

export async function loadResumeInput(
  studentId: number,
  request: ResumeRequest,
): Promise<ResumeInput> {
  const sections: ResumeSection[] = [];
  const used = new Set<string>();
  const unique = (base: string) => {
    let label = base || "Project";
    for (let n = 2; used.has(label.toLowerCase()); n++) label = `${base} ${n}`;
    used.add(label.toLowerCase());
    return label;
  };

  // Courses, in the order picked; a course with no mapped skills is left out.
  const courses: CourseBlock[] = [];
  if (request.courseIds.length > 0) {
    const [{ data, error }, mappings] = await Promise.all([
      supabase
        .from("courses")
        .select("course_id, course_code, course_name, course_name_alt")
        .in("course_id", request.courseIds),
      getMappingsForCourseIds(request.courseIds),
    ]);
    if (error) throw new Error(error.message);
    const byId = new Map((data ?? []).map((r: any) => [r.course_id as number, r]));

    for (const id of request.courseIds) {
      const row = byId.get(id);
      const mapped = mappings.get(id);
      if (!row || !mapped) continue;
      const skills = [...new Set([...mapped.skills, ...mapped.competencies].map(oneLine))].filter(
        Boolean,
      );
      if (skills.length === 0) continue;

      const code = String(row.course_code ?? "").trim();
      const name = String(row.course_name || row.course_name_alt || code).trim();
      const label = unique(toLabel(code) || toLabel(name));
      courses.push({ label, skills });
      sections.push({ kind: "course", label, courseId: id, courseCode: code, courseName: name });
    }
  }

  const toBlock = (e: ResumeEntry, label: string): EntryBlock => ({
    label,
    organization: e.organization ? oneLine(e.organization) || null : null,
    description: e.description ? oneLine(e.description) || null : null,
    results: e.results ? oneLine(e.results) || null : null,
    skills: e.skills.map(oneLine).filter(Boolean),
  });

  // Projects, research, jobs and activities: only this student's, so
  // another student's ids are ignored.
  const [projectRows, researchRows, experienceRows, activityRows] = await Promise.all([
    getProjectsByIds(studentId, request.projectIds),
    getResearchByIds(studentId, request.researchIds ?? []),
    experienceStore.getByIds(studentId, request.experienceIds ?? []),
    activityStore.getByIds(studentId, request.activityIds ?? []),
  ]);
  const projects: EntryBlock[] = [];
  for (const p of projectRows) {
    const label = unique(toLabel(oneLine(p.title)));
    projects.push(toBlock(p, label));
    sections.push({ kind: "project", label, projectId: p.id, title: p.title });
  }
  const research: EntryBlock[] = [];
  for (const r of researchRows) {
    const label = unique(toLabel(oneLine(r.title)) || "Research");
    research.push(toBlock(r, label));
    sections.push({ kind: "research", label, researchId: r.id, title: r.title });
  }

  const experience: EntryBlock[] = [];
  for (const x of experienceRows) {
    const label = unique(toLabel(oneLine(x.title)) || "Job");
    experience.push(toBlock(x, label));
    sections.push({ kind: "experience", label, experienceId: x.id, title: x.title });
  }
  const activities: EntryBlock[] = [];
  for (const a of activityRows) {
    const label = unique(toLabel(oneLine(a.title)) || "Activity");
    activities.push(toBlock(a, label));
    sections.push({ kind: "activity", label, activityId: a.id, title: a.title });
  }

  const careerGoals = request.careerGoals.map(oneLine).filter(Boolean);
  return { courses, projects, research, experience, activities, careerGoals, sections };
}

function inputBlocks(input: ResumeInput) {
  const blocks: string[] = [];
  for (const c of input.courses) {
    blocks.push(`Course: ${c.label}\n${c.skills.map((s) => `- ${s}`).join("\n")}`);
  }
  for (const p of input.projects) blocks.push(entryLines("Project", p));
  for (const r of input.research ?? []) blocks.push(entryLines("Research", r));
  for (const x of input.experience ?? []) blocks.push(entryLines("Experience", x, "Employer"));
  for (const a of input.activities ?? []) blocks.push(entryLines("Activity", a, "Role"));
  return blocks.join("\n\n");
}

// "Project: Budget App\nDescription: ...\nResults: ...\nTools and skills used: ..."
// orgLabel names the organization line: "Employer" for a job, "Role" for
// an activity.
export function entryLines(heading: string, e: EntryBlock, orgLabel = "Organization") {
  const lines = [`${heading}: ${e.label}`];
  if (e.organization) lines.push(`${orgLabel}: ${e.organization}`);
  if (e.description) lines.push(`Description: ${e.description}`);
  if (e.results) lines.push(`Results: ${e.results}`);
  if (e.skills.length > 0) lines.push(`Tools and skills used: ${e.skills.join(", ")}`);
  return lines.join("\n");
}

function goalLine(goals: string[]) {
  if (goals.length === 0) return "";
  return `\nThe student's career goal${goals.length > 1 ? "s are" : " is"}: ${goals.join("; ")}.
Where it is accurate, choose wording, verbs and emphasis that are relevant to ${
    goals.length > 1 ? "these goals" : "this goal"
  }. Never invent experience, employers, numbers or results that were not given.\n`;
}

const headerRule = `Start each section with its label exactly as written after "Course:", "Project:", "Research:", "Experience:" or "Activity:" above, followed by a colon, on its own line (for example "SER 491:"). Use the labels exactly once each, in the same order.`;

export function buildResumePrompt(input: ResumeInput) {
  return `Act as a professional resume writer.
I will provide skills learned in university courses, and projects, research, jobs and activities the student worked on.
Transform these into strong, action-oriented resume bullet points.

${inputBlocks(input)}
${goalLine(input.careerGoals)}
Requirements:
1. ${headerRule}
2. Under each course, list 2-4 bullet points using strong action verbs (e.g., Engineered, Orchestrated, Developed).
3. Under each project, research, job or activity, list 2-3 bullet points describing what the student built, studied or did, based only on the description, results and tools given. Where results are given, state them in at least one bullet.
4. Consolidate related skills within the same section where appropriate.
5. Begin each bullet point with a dash (-) on its own line.
6. Do not include any markdown formatting.
7. Return plain text only, with section headers followed by bullet points on new lines.
`;
}

export function buildTalkingPointsPrompt(input: ResumeInput) {
  return `Act as a technical interview coach.

I will provide skills learned in university courses, and projects, research, jobs and activities the student worked on.
Transform them into interview-ready talking points that a student can say out loud.

${inputBlocks(input)}
${goalLine(input.careerGoals)}
Requirements:
1. ${headerRule}
2. For each course skill provided, generate EXACTLY ONE talking point. Do NOT combine skills together, and do NOT create multiple talking points for a single skill.
3. For each project, research, job or activity, generate 2-3 talking points about what the student built or studied, the tools they used, the results and what they learned, based only on what was given.
4. Each talking point must be on its own new line and begin with a dash (-).
5. Write each talking point in first-person language (e.g., "I built...", "I implemented...", "I worked with...").
6. Each talking point should clearly explain what was done, reference tools, technologies, or concepts when possible, and sound natural for an interview response.
7. Keep each talking point concise (1-2 sentences max).
8. Do not include markdown formatting.
9. Return plain text only.

Strict Rule:
- If a course has N skills listed, you must return exactly N talking points for that course.
`;
}
