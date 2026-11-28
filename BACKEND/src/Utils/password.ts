import bcrypt from "bcrypt";

const SALT_ROUNDS = 12; // Higher = slower = more secure. 12 is a good balance.

export async function hashPassword(plaintext: string): Promise<string> {
  return bcrypt.hash(plaintext, SALT_ROUNDS);
}

export async function verifyPassword(
  plaintext: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plaintext, hash);
}

// --- Password requirements ---
// Keep these in sync with FRONTEND/src/passwordRules.ts, which shows the
// same list on the Create Account, Forgot Password and Edit Account forms.

export const PASSWORD_MIN_LENGTH = 8;
// bcrypt only reads the first 72 bytes, so anything longer is refused
// rather than silently cut off.
export const PASSWORD_MAX_BYTES = 72;

const RULES: { message: string; ok: (pw: string) => boolean }[] = [
  {
    message: `at least ${PASSWORD_MIN_LENGTH} characters`,
    ok: (pw) => pw.length >= PASSWORD_MIN_LENGTH,
  },
  { message: "an uppercase letter", ok: (pw) => /[A-Z]/.test(pw) },
  { message: "a lowercase letter", ok: (pw) => /[a-z]/.test(pw) },
  { message: "a number", ok: (pw) => /[0-9]/.test(pw) },
  {
    message: "a special character (e.g. ! @ # $ %)",
    ok: (pw) => /[^A-Za-z0-9\s]/.test(pw),
  },
];

/** Returns null when the password meets every rule, otherwise one error message. */
export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length === 0)
    return "Password is required";
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES)
    return `Password must be at most ${PASSWORD_MAX_BYTES} characters`;
  const missing = RULES.filter((r) => !r.ok(password)).map((r) => r.message);
  if (missing.length === 0) return null;
  return `Password must contain ${missing.join(", ")}`;
}
