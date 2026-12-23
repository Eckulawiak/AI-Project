// Saved resume entries a student adds once and picks when generating:
// projects (student_projects), research (student_research), work
// experience (student_experience) and activities (student_activities).
// All have a title, organization, location, dates, description, results
// and tools/skills. Every query is scoped
// to the signed-in student, so one student can never read or change
// another student's entries.
import { supabase } from "../Database/supabaseClient.js";

export const ENTRY_LIMITS = {
  maxEntries: 25,
  title: 120,
  organization: 120,
  location: 80,
  date: 40,
  description: 1000,
  results: 1000,
  maxSkills: 15,
  skill: 40,
};

export type ResumeEntry = {
  id: number;
  title: string;
  organization: string | null;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
  results: string | null;
  skills: string[];
  createdAt: string;
  updatedAt: string;
};

export type EntryInput = {
  title: string;
  organization: string | null;
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  description: string | null;
  results: string | null;
  skills: string[];
};

const COLUMNS =
  "id, title, organization, location, start_date, end_date, description, results, skills, created_at, updated_at";

function toEntry(row: any): ResumeEntry {
  return {
    id: row.id,
    title: row.title,
    organization: row.organization ?? null,
    location: row.location ?? null,
    startDate: row.start_date ?? null,
    endDate: row.end_date ?? null,
    description: row.description ?? null,
    results: row.results ?? null,
    skills: Array.isArray(row.skills) ? row.skills : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const optionalText = (
  value: unknown,
  max: number,
  what: string,
): { text: string | null } | { error: string } => {
  if (value != null && typeof value !== "string") return { error: `${what} must be text.` };
  const text = (value as string | undefined)?.trim() || null;
  if (text && text.length > max)
    return { error: `Keep the ${what.toLowerCase()} under ${max} characters.` };
  return { text };
};

// Returns the cleaned input, or an error message for the student.
// noun is "project", "research", "job" or "activity", for the messages.
export function parseEntryInput(
  body: unknown,
  noun: string,
): { input: EntryInput } | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = typeof b.title === "string" ? b.title.trim() : "";
  if (!title) return { error: `Give your ${noun} a title.` };
  if (title.length > ENTRY_LIMITS.title)
    return { error: `Keep the title under ${ENTRY_LIMITS.title} characters.` };

  const organization = optionalText(b.organization, ENTRY_LIMITS.organization, "Organization");
  if ("error" in organization) return organization;
  const location = optionalText(b.location, ENTRY_LIMITS.location, "Location");
  if ("error" in location) return location;
  const startDate = optionalText(b.startDate, ENTRY_LIMITS.date, "Start date");
  if ("error" in startDate) return startDate;
  const endDate = optionalText(b.endDate, ENTRY_LIMITS.date, "End date");
  if ("error" in endDate) return endDate;

  const description = optionalText(b.description, ENTRY_LIMITS.description, "Description");
  if ("error" in description) return description;
  const results = optionalText(b.results, ENTRY_LIMITS.results, "Results");
  if ("error" in results) return results;

  const rawSkills = b.skills ?? [];
  if (!Array.isArray(rawSkills) || rawSkills.some((s) => typeof s !== "string"))
    return { error: "Skills must be a list of words or short phrases." };
  // trim, drop blanks and case-insensitive duplicates
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const raw of rawSkills as string[]) {
    const s = raw.trim();
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    skills.push(s);
  }
  if (skills.length > ENTRY_LIMITS.maxSkills)
    return { error: `List up to ${ENTRY_LIMITS.maxSkills} skills.` };
  if (skills.some((s) => s.length > ENTRY_LIMITS.skill))
    return { error: `Keep each skill under ${ENTRY_LIMITS.skill} characters.` };

  return {
    input: {
      title,
      organization: organization.text,
      location: location.text,
      start_date: startDate.text,
      end_date: endDate.text,
      description: description.text,
      results: results.text,
      skills,
    },
  };
}

// A database error that keeps its Postgres code, so callers can tell a
// missing table or column (migration not run) from other failures.
const dbError = (e: { message: string; code?: string }) =>
  Object.assign(new Error(e.message), { code: e.code });

// Queries for one table of entries.
export type EntryTable =
  | "student_projects"
  | "student_research"
  | "student_experience"
  | "student_activities";

export function entryStore(table: EntryTable) {
  return {
    async list(studentId: number): Promise<ResumeEntry[]> {
      const { data, error } = await supabase
        .from(table)
        .select(COLUMNS)
        .eq("student_id", studentId)
        .order("created_at", { ascending: true });
      if (error) throw dbError(error);
      return (data ?? []).map(toEntry);
    },

    // Only the given student's entries, in the order asked for.
    async getByIds(studentId: number, ids: number[]): Promise<ResumeEntry[]> {
      if (ids.length === 0) return [];
      const { data, error } = await supabase
        .from(table)
        .select(COLUMNS)
        .eq("student_id", studentId)
        .in("id", ids);
      if (error) throw dbError(error);
      const byId = new Map((data ?? []).map((r: any) => [r.id as number, toEntry(r)]));
      return ids.map((id) => byId.get(id)).filter((p): p is ResumeEntry => !!p);
    },

    async count(studentId: number): Promise<number> {
      const { count, error } = await supabase
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("student_id", studentId);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },

    async create(studentId: number, input: EntryInput): Promise<ResumeEntry> {
      const { data, error } = await supabase
        .from(table)
        .insert({ student_id: studentId, ...input })
        .select(COLUMNS)
        .single();
      if (error) throw new Error(error.message);
      return toEntry(data);
    },

    // null when the entry doesn't exist or isn't this student's.
    async update(studentId: number, id: number, input: EntryInput): Promise<ResumeEntry | null> {
      const { data, error } = await supabase
        .from(table)
        .update({ ...input, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("student_id", studentId)
        .select(COLUMNS)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ? toEntry(data) : null;
    },

    async remove(studentId: number, id: number): Promise<boolean> {
      const { data, error } = await supabase
        .from(table)
        .delete()
        .eq("id", id)
        .eq("student_id", studentId)
        .select("id");
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
  };
}

export type EntryStore = ReturnType<typeof entryStore>;
