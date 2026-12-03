// The two layouts a resume can be placed into (REQ-RES-3). The PDF and
// Word downloads build the same layouts (BACKEND ResumeExportModel).
import type { ResumeTemplate } from "../services/resumeApi";

export const TEMPLATES: { id: ResumeTemplate; name: string; blurb: string }[] = [
  {
    id: "classic",
    name: "Classic",
    blurb: "Centered name, section titles over a rule. A safe choice for any field.",
  },
  {
    id: "modern",
    name: "Modern",
    blurb: "Left-aligned name with a gold accent. Clean and current.",
  },
];
