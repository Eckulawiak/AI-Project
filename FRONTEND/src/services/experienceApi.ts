// A student's saved work experience and activities for the resume
// builder. Same shape and limits as projects: for a job, title is the job
// title and organization the employer; for an activity, title is the
// organization and organization holds the student's role.
import { apiClient } from "./apiClient";
import type { ProjectInput, StudentProject } from "./projectsApi";

export type StudentExperience = StudentProject;
export type ExperienceInput = ProjectInput;

const crud = (path: string) => ({
  list: () => apiClient<StudentExperience[]>(path),
  create: (body: ExperienceInput) =>
    apiClient<StudentExperience>(path, { method: "POST", body: JSON.stringify(body) }),
  update: (id: number, body: ExperienceInput) =>
    apiClient<StudentExperience>(`${path}/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  remove: (id: number) => apiClient<void>(`${path}/${id}`, { method: "DELETE" }),
});

export const experienceApi = crud("/api/experience");
export const activitiesApi = crud("/api/activities");
