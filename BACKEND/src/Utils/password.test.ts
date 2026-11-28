// Password requirements for sign-up, password reset and profile edits.
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePassword } from "./password.js";

test("accepts a password that meets every rule", () => {
  assert.equal(validatePassword("Bobcats#2026"), null);
  assert.equal(validatePassword("aB3$efgh"), null);
});

test("rejects missing or non-string passwords", () => {
  assert.equal(validatePassword(""), "Password is required");
  assert.equal(validatePassword(undefined), "Password is required");
  assert.equal(validatePassword(12345678), "Password is required");
});

test("names each missing requirement", () => {
  assert.match(validatePassword("Ab1!")!, /at least 8 characters/);
  assert.match(validatePassword("bobcats#2026")!, /uppercase/);
  assert.match(validatePassword("BOBCATS#2026")!, /lowercase/);
  assert.match(validatePassword("Bobcats#bobcats")!, /a number/);
  assert.match(validatePassword("Bobcats2026")!, /special character/);
});

test("lists every missing rule in one message", () => {
  const msg = validatePassword("abc")!;
  for (const part of ["8 characters", "uppercase", "number", "special"])
    assert.ok(msg.includes(part), `expected "${part}" in "${msg}"`);
  assert.ok(!msg.includes("lowercase"));
});

test("a space does not count as a special character", () => {
  assert.match(validatePassword("Bobcats 2026")!, /special character/);
});

test("refuses passwords longer than bcrypt reads", () => {
  assert.match(validatePassword("Aa1!" + "x".repeat(69))!, /at most 72/);
  assert.equal(validatePassword("Aa1!" + "x".repeat(68)), null);
});
