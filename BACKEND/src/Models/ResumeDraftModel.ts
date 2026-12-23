// A student's saved resume draft (REQ-RES-4): the blocks of bullet points
// as they last saved them, including their own edits. One draft per
// student; saving replaces it.
//
// reviewed_at (REQ-SAFE-3): when the student confirmed they reviewed the
// saved content. Export needs it (REQ-RES-6). Saving any change clears it,
// so new or regenerated AI content is reviewed again before export.
import { supabase } from "../Database/supabaseClient.js";

export type DraftBullet = { text: string; edited: boolean };

export type DraftBlock = {
  key: string;
  kind: "course" | "project" | "research" | "experience" | "activity";
  refId: number;
  heading: string;
  bullets: DraftBullet[];
};

export type ResumeDraft = {
  blocks: DraftBlock[];
  updatedAt: string | null;
  reviewedAt: string | null;
};

const COLUMNS = "blocks, updated_at, reviewed_at";

const toDraft = (data: any): ResumeDraft => ({
  blocks: Array.isArray(data?.blocks) ? (data.blocks as DraftBlock[]) : [],
  updatedAt: (data?.updated_at as string | undefined) ?? null,
  reviewedAt: (data?.reviewed_at as string | undefined) ?? null,
});

// Same sections, order, headings and bullets. Compared field by field:
// Postgres jsonb doesn't keep the order of an object's keys.
export const sameContent = (a: DraftBlock[], b: DraftBlock[]) => {
  const flat = (blocks: DraftBlock[]) =>
    JSON.stringify(
      blocks.map((x) => [x.kind, x.refId, x.heading, x.bullets.map((y) => [y.text, y.edited])]),
    );
  return flat(a) === flat(b);
};

export const bulletCount = (blocks: DraftBlock[]) =>
  blocks.reduce((n, b) => n + b.bullets.length, 0);

const BLOCK_KINDS: unknown[] = ["course", "project", "research", "experience", "activity"];

export const DRAFT_LIMITS = { maxBlocks: 40, maxBullets: 8, bullet: 400, heading: 200 };

export function parseDraft(body: unknown): { blocks: DraftBlock[] } | { error: string } {
  const raw = (body as { blocks?: unknown })?.blocks;
  if (!Array.isArray(raw)) return { error: "blocks must be a list." };
  if (raw.length > DRAFT_LIMITS.maxBlocks)
    return { error: `A resume can have up to ${DRAFT_LIMITS.maxBlocks} sections.` };

  const blocks: DraftBlock[] = [];
  const seen = new Set<string>();
  for (const b of raw as any[]) {
    const kind = b?.kind;
    const refId = Number(b?.refId);
    if (
      !BLOCK_KINDS.includes(kind) ||
      !Number.isInteger(refId) ||
      refId <= 0
    )
      return { error: "Each section needs a course, project, research, job or activity." };
    const key = `${kind}:${refId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const heading = String(b?.heading ?? "").trim().slice(0, DRAFT_LIMITS.heading);
    if (!Array.isArray(b?.bullets)) return { error: "Each section needs a list of bullets." };
    if (b.bullets.length > DRAFT_LIMITS.maxBullets)
      return { error: `Keep each section to ${DRAFT_LIMITS.maxBullets} bullet points or fewer.` };

    const bullets: DraftBullet[] = [];
    for (const x of b.bullets) {
      const text = String(x?.text ?? "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      if (text.length > DRAFT_LIMITS.bullet)
        return { error: `Keep each bullet point under ${DRAFT_LIMITS.bullet} characters.` };
      bullets.push({ text, edited: x?.edited === true });
    }
    blocks.push({ key, kind, refId, heading, bullets });
  }
  return { blocks };
}

export async function getDraft(studentId: number): Promise<ResumeDraft> {
  const { data, error } = await supabase
    .from("resume_drafts")
    .select(COLUMNS)
    .eq("student_id", studentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return toDraft(data);
}

// The saved resume changed since the version these edits started from
// (another tab or device saved in between). Nothing was written; `current`
// is what is saved now, so the page can ask which to keep.
export class DraftConflict extends Error {
  status = 409;
  constructor(public current: ResumeDraft) {
    super("Your resume was changed in another tab or on another device.");
  }
}

// Save the resume. baseVersion is the updatedAt of the saved resume these
// edits started from (null if there wasn't one yet). The write only
// happens if that is still the saved version, checked in the same database
// statement, so an older tab can never silently replace newer edits.
// Saving the same content keeps the review; any change clears it.
export async function saveDraft(
  studentId: number,
  blocks: DraftBlock[],
  baseVersion: string | null,
): Promise<ResumeDraft> {
  const current = await getDraft(studentId);
  if (sameContent(current.blocks, blocks)) return current; // nothing to write
  if (current.updatedAt !== baseVersion) throw new DraftConflict(current);

  const row = { blocks, updated_at: new Date().toISOString(), reviewed_at: null };
  if (baseVersion === null) {
    // first save: insert, and lose to anyone who got there first
    const { data, error } = await supabase
      .from("resume_drafts")
      .insert({ student_id: studentId, ...row })
      .select(COLUMNS)
      .single();
    if (error?.code === "23505") throw new DraftConflict(await getDraft(studentId));
    if (error || !data) throw new Error(error?.message ?? "Could not save your resume");
    return toDraft(data);
  }

  const { data, error } = await supabase
    .from("resume_drafts")
    .update(row)
    .eq("student_id", studentId)
    .eq("updated_at", baseVersion)
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new DraftConflict(await getDraft(studentId));
  return toDraft(data);
}

export class ReviewError extends Error {
  status = 409;
}

export const CHANGED_SINCE_OPENED =
  "Your resume was changed somewhere else since you opened it. Refresh the page and review it again.";

// Mark the saved resume reviewed (or not). Only a saved resume with bullet
// points can be reviewed: the review is of what is stored, not of what is
// on screen.
//
// reviewedVersion is the updatedAt of the saved resume the student was
// looking at. The update only applies if that is still the saved version,
// in the same database statement, so a save from another tab or request
// that lands in between can't get marked reviewed unread.
export async function setReviewed(
  studentId: number,
  reviewed: boolean,
  reviewedVersion: string | null,
): Promise<ResumeDraft> {
  if (!reviewed) {
    const { data, error } = await supabase
      .from("resume_drafts")
      .update({ reviewed_at: null })
      .eq("student_id", studentId)
      .select(COLUMNS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toDraft(data) : getDraft(studentId);
  }

  const current = await getDraft(studentId);
  if (bulletCount(current.blocks) === 0)
    throw new ReviewError("Save a resume with bullet points before marking it reviewed.");
  if (!reviewedVersion) throw new ReviewError(CHANGED_SINCE_OPENED);

  const { data, error } = await supabase
    .from("resume_drafts")
    .update({ reviewed_at: new Date().toISOString() })
    .eq("student_id", studentId)
    .eq("updated_at", reviewedVersion)
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ReviewError(CHANGED_SINCE_OPENED);
  return toDraft(data);
}
