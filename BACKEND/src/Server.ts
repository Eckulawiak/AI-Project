import "dotenv/config";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import cors from "cors";
import path from "path";

// --- Route Imports ---
import { adminCoursesRouter } from "./Routers/AdminCourseRouter.js";
import { authRouter } from "./Routers/AuthRouter.js";
import { autofillRouter } from "./Routers/AutofillRouter.js";
import { facultyCoursesRouter } from "./Routers/FacultyCourseRouter.js";
import AuditRouter from "./Routers/AuditRouter.js";
import { historyRouter } from "./Routers/HistoryRouter.js";
import resumeRouter from "./Routers/ResumeRouter.js";
import publicCourseRouter from "./Routers/PublicCourseRouter.js"; // <-- NEW
import { roadmapRouter, milestonesRouter } from "./Routers/RoadmapRouter.js";
import { assessmentRouter } from "./Routers/AssessmentRouter.js";
import { skillReviewRouter } from "./Routers/SkillReviewRouter.js";
import { studentProjectRouter } from "./Routers/StudentProjectRouter.js";
import { studentResearchRouter } from "./Routers/StudentResearchRouter.js";
import { studentActivityRouter, studentExperienceRouter } from "./Routers/StudentExperienceRouter.js";

// --- Middleware Imports ---
import { RequireAdmin, RequireAuth } from "./Middleware/RequireAuth.js";
import { RequireStudent } from "./Middleware/RequireStudent.js";

const app = express();
app.disable("x-powered-by");

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_API_KEY) {
  throw new Error("Missing Supabase environment variables");
}

app.use(
  cors({
    origin: true,
    credentials: true,
    // lets the website read the file name of a resume download
    exposedHeaders: ["Content-Disposition"],
  }),
);
app.use(express.json());

// --- Public Routes ---
app.use("/api/auth", authRouter);
app.use("/api/history", RequireStudent, historyRouter);
app.use("/courses", publicCourseRouter);

// --- Protected Routes ---
app.use("/api/faculty", RequireAuth, facultyCoursesRouter);
app.use("/api/admin", RequireAdmin, adminCoursesRouter);
app.use("/api/audit-logs", AuditRouter);
app.use("/api/autofill", autofillRouter);
app.use("/api/resume", RequireStudent, resumeRouter);
app.use("/api/roadmap", RequireStudent, roadmapRouter);
app.use("/api/milestones", RequireStudent, milestonesRouter);
app.use("/api/assessment", RequireStudent, assessmentRouter);
app.use("/api/reviews", RequireStudent, skillReviewRouter);
app.use("/api/projects", RequireStudent, studentProjectRouter);
app.use("/api/research", RequireStudent, studentResearchRouter);
app.use("/api/experience", RequireStudent, studentExperienceRouter);
app.use("/api/activities", RequireStudent, studentActivityRouter);

app.get("/health", (_req: Request, res: Response) => res.json({ ok: true }));

// --- Frontend Serving ---
const frontendDistPath = path.join(process.cwd(), "../FRONTEND/dist");
app.use(express.static(frontendDistPath));

// An API address that doesn't exist is a 404, not the website page
// (test report E-48).
app.use(["/api", "/courses"], (_req: Request, res: Response) => {
  res.status(404).json({ error: "Not found" });
});

app.get(/(.*)/, (_req: Request, res: Response) => {
  res.sendFile(path.join(frontendDistPath, "index.html"), (err) => {
    // the website isn't built: say so without showing server file paths
    if (err && !res.headersSent) res.status(404).json({ error: "Not found" });
  });
});

// --- Error Handler ---
// A body that isn't valid JSON is a 400 and one that is too large is a
// 413, not a server error (test report E-45, E-46).
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const type = (err as { type?: string } | null)?.type;
  if (type === "entity.parse.failed")
    return res.status(400).json({ error: "The request body isn't valid JSON." });
  if (type === "entity.too.large")
    return res.status(413).json({ error: "The request is too large." });
  console.error(err);
  const msg = err instanceof Error ? err.message : "Internal server error";
  res.status(500).json({ error: msg });
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`Server listening on ${port}`);
});
