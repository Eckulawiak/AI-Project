// BACKEND/src/Routers/ResumeRouter.ts
import express from "express";
import {
  buildResumePrompt,
  buildTalkingPointsPrompt,
  loadResumeInput,
  parseResumeRequest,
} from "../Models/ResumeInputModel.js";
import { generateBlocks } from "../Models/ResumeBlocksModel.js";
import {
  DraftConflict,
  ReviewError,
  getDraft,
  parseDraft,
  saveDraft,
  setReviewed,
} from "../Models/ResumeDraftModel.js";
import {
  EXPORT_TYPES,
  RESUME_TEMPLATES,
  exportResume,
  getResumeHeader,
  type ExportFormat,
  type ResumeTemplate,
} from "../Models/ResumeExportModel.js";
import {
  DetailsConflict,
  getDetails,
  parseDetails,
  saveDetails,
} from "../Models/ResumeDetailsModel.js";
import { getCourseHistory, getStudentProfile } from "../Models/RoadmapModel.js";
import { completeWithFallback } from "../Utils/openRouter.js";

const router = express.Router();

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Unknown error");

// Mounted behind RequireStudent. The body holds only what the student
// picked (REQ-RES-1): { mode, courseIds, projectIds, researchIds,
// careerGoals }. Skills, project and research details are looked up on the
// server.
router.post("/generate", async (req, res) => {
  try {
    const parsed = parseResumeRequest(req.body);
    if ("error" in parsed) {
      return res.status(400).json({ error: parsed.error });
    }
    const { mode } = parsed.request;

    const input = await loadResumeInput(req.user!.userId, parsed.request);
    if (input.sections.length === 0) {
      return res.status(400).json({
        error:
          "No skills are listed for the selected classes yet. Pick other classes or add a project or research.",
      });
    }

    const prompt =
      mode === "skills"
        ? buildResumePrompt(input)
        : buildTalkingPointsPrompt(input);

    // ai_usage_log.feature only allows RESUME, SKILL_SUGGEST and INTERVIEW;
    // talking points are interview prep.
    const text = await completeWithFallback(prompt, {
      feature: mode === "skills" ? "RESUME" : "INTERVIEW",
      validate: (reply) => {
        if (reply.length < 10) throw new Error("Response was empty or invalid.");
      },
    });
    if (text == null) {
      return res.status(500).json({
        error: "Failed to generate AI content. Please try again later.",
      });
    }
    return res.status(200).json({ text, sections: input.sections });
  } catch (error: any) {
    console.error("Backend AI Generation Error:", error);
    return res
      .status(500)
      .json({ error: "An unexpected error occurred. Please try again." });
  }
});

// GET /resume/options -> who the resume is for: the student's profile
// and the course ids they've completed, to pre-select on the resume page.
router.get("/options", async (req, res) => {
  try {
    const studentId = req.user!.userId;
    const [profile, history, header] = await Promise.all([
      getStudentProfile(studentId),
      getCourseHistory(studentId),
      getResumeHeader(studentId),
    ]);
    const completedCourseIds = [...history]
      .filter(([, status]) => status === "COMPLETED")
      .map(([id]) => id);
    // header: the name and contact line the resume templates show
    res.json({ profile, completedCourseIds, header });
  } catch (e) {
    res.status(500).json({ error: errorMessage(e) });
  }
});

// GET /resume/details -> contact details, education, certifications and
// grouped skills: the parts of the resume the AI never writes.
router.get("/details", async (req, res) => {
  try {
    res.json(await getDetails(req.user!.userId));
  } catch (e) {
    console.error("Failed to load resume details:", e);
    res.status(500).json({ error: "Couldn't load your resume details." });
  }
});

// PUT /resume/details { phone, location, contactEmail, linkedinUrl,
// websiteUrl, education[], certifications[], baseVersion }
// baseVersion: the updatedAt of the saved details the form started from
// (null for a first save). 409 with the saved details if they changed
// since, from another tab or device.
// The student typed all of it, so unlike AI bullet points it needs no
// review before download.
router.put("/details", async (req, res) => {
  const base = req.body?.baseVersion;
  if (base !== null && typeof base !== "string")
    return res.status(400).json({ error: "baseVersion (the saved version you edited) is required." });
  const parsed = parseDetails(req.body);
  if ("error" in parsed) return res.status(400).json({ error: parsed.error });
  try {
    res.json(await saveDetails(req.user!.userId, parsed.details, base));
  } catch (e) {
    if (e instanceof DetailsConflict)
      return res.status(409).json({ error: e.message, conflict: true, current: e.current });
    console.error("Failed to save resume details:", e);
    res.status(500).json({ error: "Couldn't save your resume details." });
  }
});

// POST /resume/blocks { courseIds, projectIds, researchIds, experienceIds, activityIds, careerGoals, instructions? }
// One block of bullet points per course, project and research (REQ-RES-2).
// To regenerate a single block, send just that one (REQ-RES-5), optionally
// with the student's own instructions for how to write it.
router.post("/blocks", async (req, res) => {
  try {
    const parsed = parseResumeRequest({ ...req.body, mode: "skills" });
    if ("error" in parsed) return res.status(400).json({ error: parsed.error });
    const blocks = await generateBlocks(req.user!.userId, parsed.request);
    res.json({ blocks });
  } catch (e) {
    console.error("Resume block generation failed:", e);
    res.status(500).json({ error: "Couldn't generate bullet points. Try again." });
  }
});

// GET /resume/draft -> the student's saved resume, or no blocks
router.get("/draft", async (req, res) => {
  try {
    res.json(await getDraft(req.user!.userId));
  } catch (e) {
    res.status(500).json({ error: errorMessage(e) });
  }
});

// PUT /resume/draft { blocks, baseVersion } -> save the resume, edits included (REQ-RES-4)
// baseVersion: the updatedAt of the saved resume the edits started from
// (null for a first save). 409 with the saved resume if it has changed
// since, from another tab or device (REQ-RES-7).
router.put("/draft", async (req, res) => {
  try {
    const base = req.body?.baseVersion;
    if (base !== null && typeof base !== "string")
      return res.status(400).json({ error: "baseVersion (the saved version you edited) is required." });
    const parsed = parseDraft(req.body);
    if ("error" in parsed) return res.status(400).json({ error: parsed.error });
    res.json(await saveDraft(req.user!.userId, parsed.blocks, base));
  } catch (e) {
    if (e instanceof DraftConflict)
      return res.status(409).json({ error: e.message, conflict: true, current: e.current });
    res.status(500).json({ error: errorMessage(e) });
  }
});

// PUT /resume/draft/review { reviewed: true | false, updatedAt } -> the
// student confirms they've read and checked the saved resume (REQ-SAFE-3).
// updatedAt is the saved version they were looking at; if it has changed
// since, the answer is 409 and nothing is marked. Saving a change
// afterwards clears the review.
router.put("/draft/review", async (req, res) => {
  const reviewed = req.body?.reviewed;
  if (typeof reviewed !== "boolean")
    return res.status(400).json({ error: "reviewed must be true or false." });
  const version = req.body?.updatedAt;
  if (reviewed && typeof version !== "string")
    return res.status(400).json({ error: "updatedAt (the saved version you reviewed) is required." });
  try {
    res.json(await setReviewed(req.user!.userId, reviewed, reviewed ? version : null));
  } catch (e) {
    if (e instanceof ReviewError) return res.status(e.status).json({ error: e.message });
    res.status(500).json({ error: errorMessage(e) });
  }
});

// GET /resume/export?format=pdf|docx&template=classic|modern -> the saved, reviewed resume as a
// file download (REQ-RES-6). 409 with the reason if it isn't reviewed yet.
router.get("/export", async (req, res) => {
  const format = req.query.format;
  if (format !== "pdf" && format !== "docx")
    return res.status(400).json({ error: "format must be pdf or docx." });
  // the template the student picked (REQ-RES-3); Classic if none
  const template = req.query.template ?? "classic";
  if (!RESUME_TEMPLATES.includes(template as ResumeTemplate))
    return res.status(400).json({ error: `template must be ${RESUME_TEMPLATES.join(" or ")}.` });
  try {
    const result = await exportResume(
      req.user!.userId,
      format as ExportFormat,
      template as ResumeTemplate,
    );
    if ("blocked" in result) return res.status(409).json({ error: result.blocked });
    res.setHeader("Content-Type", EXPORT_TYPES[format as ExportFormat]);
    res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(result.file);
  } catch (e) {
    console.error("Resume export failed:", e);
    res.status(500).json({ error: "Couldn't create the file. Try again." });
  }
});

export default router;
