import jwt from "jsonwebtoken";

const SECRET = process.env.JWT_SECRET;
if (!SECRET) throw new Error("JWT_SECRET env variable is not set");
const JWT_SECRET: string = SECRET;

// Changed from "8h" to "30m" to minimize the attack window if a token is compromised
const EXPIRES_IN = "1h";

export interface TokenPayload {
  userId: number;
  userType: "Student" | "Faculty/Administrator" | "Administrator";
  userEmail: string;
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: EXPIRES_IN });
}

// Tokens signed out before they expired (test report E-09). Kept in memory
// until their own expiry, so a server restart forgets them; they still
// expire within the hour.
const revoked = new Map<string, number>(); // token -> expiry, ms

export function revokeToken(token: string) {
  let payload: jwt.JwtPayload | string;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    return; // already invalid or expired
  }
  const exp = typeof payload === "object" && payload.exp ? payload.exp * 1000 : Date.now() + 3_600_000;
  revoked.set(token, exp);
  const now = Date.now();
  for (const [t, until] of revoked) if (until <= now) revoked.delete(t);
}

export function verifyToken(token: string): TokenPayload {
  if (revoked.has(token)) throw new Error("Token was signed out");
  return jwt.verify(token, JWT_SECRET) as TokenPayload;
}
