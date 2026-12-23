// Work experience (jobs, internships, part-time work) and activities
// (clubs, sports, Greek life, leadership) for the resume builder. Same
// shape as projects; see ResumeEntriesModel.ts. For experience the title
// is the job title and organization the employer; for activities the
// title is the organization and organization holds the student's role.
import { entryStore } from "./ResumeEntriesModel.js";

export const experienceStore = entryStore("student_experience");
export const activityStore = entryStore("student_activities");
