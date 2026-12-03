// A copy of resume edits that haven't reached the server yet (REQ-RES-7),
// kept on this device so nothing is lost if the browser closes, the
// network drops or the login expires before an autosave lands. It's
// removed as soon as the server has the same content.
//
// One copy per student (by login email), in localStorage so it survives
// closing the browser. `base` is the saved version the edits started from:
// the copy is only restored onto that same version, never over a newer
// save made somewhere else.
import { loadSession } from "../Session";
import type { DraftBlock } from "./resumeApi";

export interface ResumeBackup {
  base: string | null; // updatedAt of the saved resume the edits began from
  blocks: DraftBlock[];
  at: number; // when the copy was taken (ms)
}

const key = () => {
  const email = loadSession()?.userEmail?.trim().toLowerCase();
  return email ? `qu_resume_backup:${email}` : null;
};

export function readBackup(): ResumeBackup | null {
  const k = key();
  if (!k) return null;
  try {
    const raw = localStorage.getItem(k);
    if (!raw) return null;
    const b = JSON.parse(raw) as ResumeBackup;
    return Array.isArray(b?.blocks) ? b : null;
  } catch {
    return null;
  }
}

export function writeBackup(backup: ResumeBackup): void {
  const k = key();
  if (!k) return;
  try {
    localStorage.setItem(k, JSON.stringify(backup));
  } catch {
    // storage full or blocked (private mode): the autosave still runs
  }
}

export function clearBackup(): void {
  const k = key();
  if (!k) return;
  try {
    localStorage.removeItem(k);
  } catch {
    // nothing to do
  }
}
