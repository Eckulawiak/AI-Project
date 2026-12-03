import { Router } from "express";
import {
  addResearch,
  editResearch,
  getMyResearch,
  removeResearch,
} from "../Controllers/StudentResearchController.js";

// A student's saved research for the resume (mounted behind RequireStudent).
export const studentResearchRouter = Router();

studentResearchRouter.get("/", getMyResearch);
studentResearchRouter.post("/", addResearch);
studentResearchRouter.put("/:id", editResearch);
studentResearchRouter.delete("/:id", removeResearch);
