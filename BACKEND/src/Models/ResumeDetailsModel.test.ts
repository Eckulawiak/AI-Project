// Resume details: an older tab must never silently replace newer details,
// and an export never goes out quietly missing them. Run with: npm test
//
// A small stand-in for the Supabase REST API, like ResumeDraftModel.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";

type Row = Record<string, unknown> & { student_id: number; updated_at: string };
let row: Row | null;
// when set, every request fails with this Postgres error
let failWith: { code: string; message: string } | null = null;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  if (failWith) return reply(failWith, 400);
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const method = (init.method ?? "GET").toUpperCase();
  const wantsOne = new Headers(init.headers).get("accept")?.includes("vnd.pgrst.object");
  const matches =
    row !== null &&
    [...url.searchParams].every(([col, val]) =>
      !val.startsWith("eq.") ? true : String((row as any)[col]) === val.slice(3),
    );
  if (method === "GET") {
    const out = matches ? [row] : [];
    return reply(wantsOne ? (out[0] ?? null) : out);
  }
  if (method === "POST") {
    if (row) return reply({ code: "23505", message: "duplicate key value" }, 409);
    row = JSON.parse(String(init.body)) as Row;
    return reply(wantsOne ? row : [row], 201);
  }
  if (method === "PATCH") {
    if (matches) Object.assign(row!, JSON.parse(String(init.body)));
    const out = matches ? [row] : [];
    return reply(wantsOne ? (out[0] ?? null) : out);
  }
  return reply([]);
}) as typeof fetch;

process.env.SUPABASE_URL ??= "http://supabase.test";
process.env.SUPABASE_API_KEY ??= "test-key";
const { DetailsConflict, EMPTY_DETAILS, getDetailsForExport, parseDetails, saveDetails } =
  await import("./ResumeDetailsModel.js");

const saved = "2026-12-20T10:00:00.000+00:00";
const freshRow = (): Row => ({
  student_id: 7,
  phone: "203.555.0100",
  location: null,
  contact_email: null,
  linkedin_url: null,
  website_url: null,
  education: [],
  certifications: [],
  updated_at: saved,
});
const mine = { ...EMPTY_DETAILS, phone: "860.555.0199" };

test("saving on the version the form started from works", async () => {
  failWith = null;
  row = freshRow();
  const out = await saveDetails(7, mine, saved);
  assert.equal(out.phone, "860.555.0199");
  assert.notEqual(out.updatedAt, saved);
});

test("a save from an older tab is refused and changes nothing", async () => {
  failWith = null;
  row = freshRow();
  await assert.rejects(saveDetails(7, mine, "2026-12-19T09:00:00.000+00:00"), (e: unknown) => {
    assert.ok(e instanceof DetailsConflict);
    assert.equal((e as InstanceType<typeof DetailsConflict>).current.phone, "203.555.0100");
    return true;
  });
  assert.equal(row!.phone, "203.555.0100");
});

test("a first save loses to one that got there first", async () => {
  failWith = null;
  row = null;
  const first = await saveDetails(7, mine, null);
  assert.equal(first.phone, "860.555.0199");
  await assert.rejects(saveDetails(7, { ...mine, phone: "1" }, null), DetailsConflict);
  assert.equal(row!.phone, "860.555.0199");
});

test("export goes without details only when the table isn't there yet", async () => {
  row = freshRow();
  failWith = { code: "PGRST205", message: "Could not find the table in the schema cache" };
  assert.deepEqual(await getDetailsForExport(7), EMPTY_DETAILS);
  failWith = { code: "42501", message: "permission denied" };
  await assert.rejects(getDetailsForExport(7), /permission denied/);
  failWith = null;
});

test("a long web address that fits only without https:// is refused", () => {
  const bare = `example.com/${"a".repeat(200 - "example.com/".length)}`;
  assert.equal(bare.length, 200);
  assert.match((parseDetails({ websiteUrl: bare }) as any).error, /under 200 characters/);
  const ok = parseDetails({ websiteUrl: bare.slice(0, 192) });
  assert.ok("details" in ok && ok.details.websiteUrl.length <= 200);
});

test("a save whose saved row is gone saves fresh instead of reporting a conflict", async () => {
  failWith = null;
  row = null; // the row was deleted after the form loaded
  const out = await saveDetails(7, mine, saved);
  assert.equal(out.phone, "860.555.0199");
  assert.equal(row!.phone, "860.555.0199");
});
