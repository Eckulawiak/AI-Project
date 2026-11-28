// Sign-ups waiting for their emailed 6-digit code.
//
// The account row is only written once the right code comes back, so an
// unverified account never exists in the database and no schema change is
// needed. Entries live in this server process's memory: a restart drops
// sign-ups in progress (the person just signs up again), and this assumes
// one backend process, which is how the app is deployed.

export const CODE_TTL_MS = 15 * 60 * 1000;
export const MAX_WRONG_CODES = 5;
export const MAX_CODE_SENDS = 5;
// Hard cap so a flood of fake sign-ups can't grow memory without limit.
const MAX_PENDING = 5000;

export interface PendingSignup {
  kind: "student" | "faculty";
  /** Row to insert once verified; the password is already bcrypt-hashed. */
  row: Record<string, unknown>;
  code: string;
  expiresAt: number;
  wrongCodes: number;
  sends: number;
}

const pending = new Map<string, PendingSignup>();

function key(email: string): string {
  return email.trim().toLowerCase();
}

function sweep(now = Date.now()): void {
  for (const [k, p] of pending) if (p.expiresAt < now) pending.delete(k);
}

export function generateCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/** Starts (or restarts) a sign-up. Returns the code to email, or null when full. */
export function startPendingSignup(
  email: string,
  kind: PendingSignup["kind"],
  row: Record<string, unknown>,
): string | null {
  sweep();
  if (!pending.has(key(email)) && pending.size >= MAX_PENDING) return null;
  const code = generateCode();
  pending.set(key(email), {
    kind,
    row,
    code,
    expiresAt: Date.now() + CODE_TTL_MS,
    wrongCodes: 0,
    sends: 1,
  });
  return code;
}

/** Issues a new code for a sign-up in progress. Null if none, or too many sends. */
export function resendPendingCode(email: string): string | null {
  sweep();
  const p = pending.get(key(email));
  if (!p || p.sends >= MAX_CODE_SENDS) return null;
  p.code = generateCode();
  p.expiresAt = Date.now() + CODE_TTL_MS;
  p.wrongCodes = 0;
  p.sends += 1;
  return p.code;
}

export type CheckResult =
  | { ok: true; signup: PendingSignup }
  | { ok: false; reason: "none" | "expired" | "wrong" | "locked" };

/**
 * Checks a code. On success the sign-up is removed (so it can be used only
 * once) and returned for the caller to insert. Too many wrong codes also
 * remove it, and the person has to sign up again.
 */
export function checkPendingCode(email: string, code: string): CheckResult {
  const k = key(email);
  const p = pending.get(k);
  if (!p) return { ok: false, reason: "none" };
  if (p.expiresAt < Date.now()) {
    pending.delete(k);
    return { ok: false, reason: "expired" };
  }
  if (p.code !== String(code).trim()) {
    p.wrongCodes += 1;
    if (p.wrongCodes >= MAX_WRONG_CODES) {
      pending.delete(k);
      return { ok: false, reason: "locked" };
    }
    return { ok: false, reason: "wrong" };
  }
  pending.delete(k);
  return { ok: true, signup: p };
}

export function cancelPendingSignup(email: string): void {
  pending.delete(key(email));
}

// Drop expired entries now and then even if nobody signs up.
setInterval(sweep, 60 * 1000).unref();
