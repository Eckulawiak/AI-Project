// /api/research: a student's saved research for the resume builder.
import { researchStore } from "../Models/StudentResearchModel.js";
import { entryController } from "./ResumeEntryController.js";

const c = entryController(researchStore, "research", "research");

export const getMyResearch = c.list;
export const addResearch = c.add;
export const editResearch = c.edit;
export const removeResearch = c.remove;
