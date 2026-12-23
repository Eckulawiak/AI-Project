// /api/experience and /api/activities: a student's saved work experience
// and activities for the resume builder (mounted behind RequireStudent).
import { Router } from "express";
import { activityStore, experienceStore } from "../Models/StudentExperienceModel.js";
import { entryController } from "../Controllers/ResumeEntryController.js";
import type { EntryStore } from "../Models/ResumeEntriesModel.js";

function entryRouter(store: EntryStore, noun: string, plural: string) {
  const c = entryController(store, noun, plural);
  const router = Router();
  router.get("/", c.list);
  router.post("/", c.add);
  router.put("/:id", c.edit);
  router.delete("/:id", c.remove);
  return router;
}

export const studentExperienceRouter = entryRouter(experienceStore, "job", "jobs");
export const studentActivityRouter = entryRouter(activityStore, "activity", "activities");
