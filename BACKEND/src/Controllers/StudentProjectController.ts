// /api/projects: a student's saved projects for the resume builder
// (REQ-RES-1).
import { projectStore } from "../Models/StudentProjectsModel.js";
import { entryController } from "./ResumeEntryController.js";

const c = entryController(projectStore, "project", "projects");

export const getMyProjects = c.list;
export const addProject = c.add;
export const editProject = c.edit;
export const removeProject = c.remove;
