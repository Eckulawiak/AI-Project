// Research a student did (independent study, lab work, thesis, faculty-led
// research) for the resume builder. Same shape as projects; see
// ResumeEntriesModel.ts.
import { entryStore, parseEntryInput } from "./ResumeEntriesModel.js";

export const researchStore = entryStore("student_research");

export const parseResearchInput = (body: unknown) => parseEntryInput(body, "research");
export const getResearchByIds = researchStore.getByIds;
