// Marking a resume reviewed (REQ-SAFE-3) only applies to the saved version
// the student was looking at. Run with: npm test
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

let row: Row;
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
  const matches = [...url.searchParams].every(([col, val]) => {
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
  if (method === "PATCH") {
    if (matches) Object.assign(row, JSON.parse(String(init.body)));
    const out = matches ? [row] : [];
    if (wantsOne && out.length === 0)
      return reply({ code: "PGRST116", details: "The result contains 0 rows", message: "no rows" }, 406);
    return reply(wantsOne ? out[0] : out);
  }
  return reply([]);
}) as typeof fetch;

process.env.SUPABASE_URL ??= "http://supabase.test";
process.env.SUPABASE_API_KEY ??= "test-key";
const { setReviewed, ReviewError, CHANGED_SINCE_OPENED } = await import("./ResumeDraftModel.js");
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
    row.blocks = structuredClone(unreadBlocks);
    row.updated_at = "2026-12-02T21:00:05.000+00:00";
    row.reviewed_at = null;
  };

  await assert.rejects(setReviewed(7, true, versionOnScreen), (e: unknown) => {
    assert.ok(e instanceof ReviewError);
    assert.equal((e as Error).message, CHANGED_SINCE_OPENED);
    return true;
  });
  assert.equal(row.reviewed_at, null, "the unread content must stay unreviewed");
  assert.match(
    exportBlocker({ blocks: row.blocks as any, updatedAt: row.updated_at, reviewedAt: row.reviewed_at })!,
    /Review your resume/,
  );
});

test("reviewing the version on screen marks it reviewed and allows export", async () => {
  row = freshRow();
  const draft = await setReviewed(7, true, row.updated_at);
  assert.ok(draft.reviewedAt);
  assert.equal(exportBlocker(draft), null);
});

test("a review of an older version is refused", async () => {
  row = freshRow();
  await assert.rejects(setReviewed(7, true, "2026-12-01T09:00:00.000+00:00"), ReviewError);
  await assert.rejects(setReviewed(7, true, null), ReviewError);
  assert.equal(row.reviewed_at, null);
});

test("un-reviewing always works", async () => {
  row = { ...freshRow(), reviewed_at: "2026-12-02T21:01:00.000+00:00" };
  const draft = await setReviewed(7, false, null);
  assert.equal(draft.reviewedAt, null);
});
