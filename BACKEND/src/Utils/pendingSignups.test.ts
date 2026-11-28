// Sign-ups held in memory until the emailed code is entered.
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  startPendingSignup,
  resendPendingCode,
  checkPendingCode,
  MAX_WRONG_CODES,
  MAX_CODE_SENDS,
  CODE_TTL_MS,
} from "./pendingSignups.js";

const row = { student_qu_email: "x@quinnipiac.edu", password: "hash" };

test("the right code returns the sign-up once", () => {
  const code = startPendingSignup("a@quinnipiac.edu", "student", row)!;
  assert.match(code, /^\d{6}$/);
  const r = checkPendingCode("A@quinnipiac.edu ", code);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.signup.row, row);
  assert.deepEqual(checkPendingCode("a@quinnipiac.edu", code), {
    ok: false,
    reason: "none",
  });
});

test("too many wrong codes cancel the sign-up", () => {
  const code = startPendingSignup("b@quinnipiac.edu", "student", row)!;
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 1; i < MAX_WRONG_CODES; i++)
    assert.deepEqual(checkPendingCode("b@quinnipiac.edu", wrong), {
      ok: false,
      reason: "wrong",
    });
  assert.deepEqual(checkPendingCode("b@quinnipiac.edu", wrong), {
    ok: false,
    reason: "locked",
  });
  assert.equal(checkPendingCode("b@quinnipiac.edu", code).ok, false);
});

test("an expired code is refused", (t) => {
  const code = startPendingSignup("c@quinnipiac.edu", "faculty", row)!;
  const now = Date.now();
  t.mock.method(Date, "now", () => now + CODE_TTL_MS + 1);
  assert.deepEqual(checkPendingCode("c@quinnipiac.edu", code), {
    ok: false,
    reason: "expired",
  });
});

test("resend replaces the code and is capped", () => {
  const first = startPendingSignup("d@quinnipiac.edu", "student", row)!;
  let latest = first;
  for (let i = 1; i < MAX_CODE_SENDS; i++) {
    const next = resendPendingCode("d@quinnipiac.edu");
    assert.ok(next);
    latest = next!;
  }
  assert.equal(resendPendingCode("d@quinnipiac.edu"), null);
  if (latest !== first)
    assert.equal(checkPendingCode("d@quinnipiac.edu", first).ok, false);
  assert.equal(checkPendingCode("d@quinnipiac.edu", latest).ok, true);
});

test("resend for an unknown email does nothing", () => {
  assert.equal(resendPendingCode("nobody@quinnipiac.edu"), null);
});
