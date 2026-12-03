// Saving (REQ-RES-7) and marking reviewed (REQ-SAFE-3) only apply to the
// saved version the student was working from. Run with: npm test
//
// A small stand-in for the Supabase REST API lets a "save from another
// tab" land between the server reading the resume and marking it
// reviewed, which is the race this guards against.
import { test } from "node:test";
import assert from "node:assert/strict";

type Row = { student_id: number; blocks: unknown[]; updated_at: string; reviewed_at: string | null };

const reviewedBlocks = [
  { key: "course:1", kind: "course", refId: 1, heading: "SER 120", bullets: [{ text: "Read this one", edited: false }] },
];
const unreadBlocks = [
  { key: "course:1", kind: "course", refId: 1, heading: "SER 120", bullets: [{ text: "Regenerated, never read", edited: false }] },
];

let row: Row | null;
// runs once, right after the server reads the resume
let afterRead: (() => void) | null = null;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// The Supabase client keeps the fetch it finds when it's created, so this
// goes in before the models are imported.
globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const method = (init.method ?? "GET").toUpperCase();
  const wantsOne = new Headers(init.headers).get("accept")?.includes("vnd.pgrst.object");
  const matches =
    row !== null &&
    [...url.searchParams].every(([col, val]) => {
      if (!val.startsWith("eq.")) return true;
      return String((row as any)[col]) === val.slice(3);
    });

  if (method === "GET") {
    const out = matches ? [row] : [];
    const hook = afterRead;
    afterRead = null;
    hook?.();
    return reply(out);
  }
  if (method === "POST") {
    if (row) return reply({ code: "23505", message: "duplicate key value" }, 409);
    row = JSON.parse(String(init.body)) as Row;
    return reply(wantsOne ? row : [row], 201);
  }
  if (method === "PATCH") {
    if (matches) Object.assign(row!, JSON.parse(String(init.body)));
    const out = matches ? [row] : [];
    if (wantsOne && out.length === 0)
      return reply({ code: "PGRST116", details: "The result contains 0 rows", message: "no rows" }, 406);
    return reply(wantsOne ? out[0] : out);
  }
  return reply([]);
}) as typeof fetch;

process.env.SUPABASE_URL ??= "http://supabase.test";
process.env.SUPABASE_API_KEY ??= "test-key";
const { setReviewed, saveDraft, DraftConflict, ReviewError, CHANGED_SINCE_OPENED } = await import(
  "./ResumeDraftModel.js"
);
const { exportBlocker } = await import("./ResumeExportModel.js");

const freshRow = (): Row => ({
  student_id: 7,
  blocks: structuredClone(reviewedBlocks),
  updated_at: "2026-12-02T21:00:00.000+00:00",
  reviewed_at: null,
});

test("a save that lands during the review is not marked reviewed", async () => {
  row = freshRow();
  const versionOnScreen = row.updated_at;
  // another tab saves regenerated content right after the server reads
  afterRead = () => {
    row!.blocks = structuredClone(unreadBlocks);
    row!.updated_at = "2026-12-02T21:00:05.000+00:00";
    row!.reviewed_at = null;
  };

  await assert.rejects(setReviewed(7, true, versionOnScreen), (e: unknown) => {
    assert.ok(e instanceof ReviewError);
    assert.equal((e as Error).message, CHANGED_SINCE_OPENED);
    return true;
  });
  assert.equal(row!.reviewed_at, null, "the unread content must stay unreviewed");
  assert.match(
    exportBlocker({ blocks: row!.blocks as any, updatedAt: row!.updated_at, reviewedAt: row!.reviewed_at })!,
    /Review your resume/,
  );
});

test("reviewing the version on screen marks it reviewed and allows export", async () => {
  row = freshRow();
  const draft = await setReviewed(7, true, row!.updated_at);
  assert.ok(draft.reviewedAt);
  assert.equal(exportBlocker(draft), null);
});

test("a review of an older version is refused", async () => {
  row = freshRow();
  await assert.rejects(setReviewed(7, true, "2026-12-01T09:00:00.000+00:00"), ReviewError);
  await assert.rejects(setReviewed(7, true, null), ReviewError);
  assert.equal(row!.reviewed_at, null);
});

test("un-reviewing always works", async () => {
  row = { ...freshRow(), reviewed_at: "2026-12-02T21:01:00.000+00:00" };
  const draft = await setReviewed(7, false, null);
  assert.equal(draft.reviewedAt, null);
});

// ---------------------------------------------------------------------
// Saving: an older tab must never silently replace newer edits
// ---------------------------------------------------------------------
const otherTabBlocks = [
  { key: "course:1", kind: "course", refId: 1, heading: "SER 120", bullets: [{ text: "Saved in the other tab", edited: true }] },
];
const myBlocks = [
  { key: "course:1", kind: "course", refId: 1, heading: "SER 120", bullets: [{ text: "Typed in this tab", edited: true }] },
];

test("saving on the version it started from works and clears the review", async () => {
  row = { ...freshRow(), reviewed_at: "2026-12-02T21:01:00.000+00:00" };
  const saved = await saveDraft(7, structuredClone(myBlocks) as any, "2026-12-02T21:00:00.000+00:00");
  assert.equal((saved.blocks[0] as any).bullets[0].text, "Typed in this tab");
  assert.notEqual(saved.updatedAt, "2026-12-02T21:00:00.000+00:00");
  assert.equal(saved.reviewedAt, null);
});

test("an older tab's save is refused, and the newer edits stay", async () => {
  row = { ...freshRow(), blocks: structuredClone(otherTabBlocks), updated_at: "2026-12-02T21:05:00.000+00:00" };
  await assert.rejects(saveDraft(7, structuredClone(myBlocks) as any, "2026-12-02T21:00:00.000+00:00"), (e: unknown) => {
    assert.ok(e instanceof DraftConflict);
    assert.equal(((e as any).current.blocks[0] as any).bullets[0].text, "Saved in the other tab");
    return true;
  });
  assert.equal((row!.blocks[0] as any).bullets[0].text, "Saved in the other tab");
});

test("a save from another tab that lands mid-save wins, not the stale one", async () => {
  row = freshRow();
  afterRead = () => {
    row!.blocks = structuredClone(otherTabBlocks);
    row!.updated_at = "2026-12-02T21:00:07.000+00:00";
  };
  await assert.rejects(saveDraft(7, structuredClone(myBlocks) as any, "2026-12-02T21:00:00.000+00:00"), DraftConflict);
  assert.equal((row!.blocks[0] as any).bullets[0].text, "Saved in the other tab");
});

test("saving what is already saved is not a conflict", async () => {
  row = { ...freshRow(), blocks: structuredClone(myBlocks), updated_at: "2026-12-02T21:05:00.000+00:00" };
  const saved = await saveDraft(7, structuredClone(myBlocks) as any, "2026-12-02T21:00:00.000+00:00");
  assert.equal(saved.updatedAt, "2026-12-02T21:05:00.000+00:00");
});

test("a first save inserts, and loses to a first save from another tab", async () => {
  row = null;
  const saved = await saveDraft(7, structuredClone(myBlocks) as any, null);
  assert.equal((saved.blocks[0] as any).bullets[0].text, "Typed in this tab");
  // the other tab also thinks it's first
  await assert.rejects(saveDraft(7, structuredClone(otherTabBlocks) as any, null), DraftConflict);
  assert.equal((row!.blocks[0] as any).bullets[0].text, "Typed in this tab");
});
