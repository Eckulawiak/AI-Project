// Password requirements shown on Create Account, Forgot Password and Edit
// Account. Keep in sync with BACKEND/src/Utils/password.ts, which enforces
// the same rules on the server.

export const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 72; // bcrypt reads only the first 72 bytes

export const PASSWORD_RULES: { label: string; ok: (pw: string) => boolean }[] =
  [
    {
      label: `At least ${PASSWORD_MIN_LENGTH} characters`,
      ok: (pw) => pw.length >= PASSWORD_MIN_LENGTH,
    },
    { label: "An uppercase letter", ok: (pw) => /[A-Z]/.test(pw) },
    { label: "A lowercase letter", ok: (pw) => /[a-z]/.test(pw) },
    { label: "A number", ok: (pw) => /[0-9]/.test(pw) },
    {
      label: "A special character (e.g. ! @ # $ %)",
      ok: (pw) => /[^A-Za-z0-9\s]/.test(pw),
    },
  ];

/** Returns null when the password meets every rule, otherwise an error message. */
export function validatePassword(pw: string): string | null {
  if (!pw) return "Password is required";
  if (new TextEncoder().encode(pw).length > PASSWORD_MAX_BYTES)
    return `Password must be at most ${PASSWORD_MAX_BYTES} characters`;
  if (PASSWORD_RULES.every((r) => r.ok(pw))) return null;
  return "Password doesn't meet all the requirements below";
}
