// A student's saved research for the resume builder. Same shape and limits
// as projects.
import { apiClient } from "./apiClient";
import type { ProjectInput, StudentProject } from "./projectsApi";

export type StudentResearch = StudentProject;
export type ResearchInput = ProjectInput;

export const getResearch = () => apiClient<StudentResearch[]>("/api/research");

export const createResearch = (body: ResearchInput) =>
  apiClient<StudentResearch>("/api/research", { method: "POST", body: JSON.stringify(body) });

export const updateResearch = (id: number, body: ResearchInput) =>
  apiClient<StudentResearch>(`/api/research/${id}`, { method: "PUT", body: JSON.stringify(body) });

export const deleteResearch = (id: number) =>
  apiClient<void>(`/api/research/${id}`, { method: "DELETE" });
