// Student projects for the resume builder (REQ-RES-1). Shares its shape
// and queries with research entries; see ResumeEntriesModel.ts.
import { ENTRY_LIMITS, entryStore, parseEntryInput, type EntryInput, type ResumeEntry } from "./ResumeEntriesModel.js";

export const PROJECT_LIMITS = { ...ENTRY_LIMITS, maxProjects: ENTRY_LIMITS.maxEntries };

export type StudentProject = ResumeEntry;
export type ProjectInput = EntryInput;

export const projectStore = entryStore("student_projects");

export const parseProjectInput = (body: unknown) => parseEntryInput(body, "project");
export const listProjects = projectStore.list;
export const getProjectsByIds = projectStore.getByIds;
export const countProjects = projectStore.count;
export const createProject = projectStore.create;
export const updateProject = projectStore.update;
export const deleteProject = projectStore.remove;
