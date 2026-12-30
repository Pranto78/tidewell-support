import { createHmac, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "./db";
import { matchesPassword } from "./password";

const secure = process.env.NODE_ENV === "production";
export const cookieName = secure ? "__Host-tidewell-staff" : "tidewell-staff";
export const cookieOptions = {
  path: "/",
  httpOnly: true,
  secure,
  sameSite: "strict",
  maxAge: 8 * 60 * 60,
} as const;

/** Staff actions must come from a page on this site. */
export function sameOrigin(request: NextRequest) {
  const scheme = cookieOptions.secure ? "https:" : request.nextUrl.protocol;
  const host = request.headers.get("host");
  return !!host && request.headers.get("origin") === `${scheme}//${host}`;
}

function digest(token: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) throw new Error("Invalid session configuration");
  return createHmac("sha256", Buffer.from(secret, "hex")).update(token).digest("hex");
}

export async function signIn(email: string, password: string) {
  // One shared budget for the single account, enforced across server instances.
  // Reserve before hashing so simultaneous requests cannot bypass the limit.
  const {
    rows: [user],
  } = await db().query(
    `UPDATE staff_users SET
       attempts = CASE WHEN window_start <= now() - interval '1 minute' THEN 1 ELSE attempts + 1 END,
       window_start = CASE WHEN window_start <= now() - interval '1 minute' THEN now() ELSE window_start END
     WHERE id = 1 AND (attempts < 10 OR window_start <= now() - interval '1 minute')
     RETURNING email, password_hash`,
  );
  if (!user) return { error: "limited" } as const;
  const valid = await matchesPassword(password, user.password_hash);
  if (!valid || user.email !== email) return { error: "invalid" } as const;

  const token = randomBytes(32).toString("base64url");
  // Recheck the password hash under a row lock in case credentials just rotated.
  const inserted = await db().query(
    `WITH verified AS (
       UPDATE staff_users SET attempts = 0 WHERE id = 1 AND password_hash = $1 RETURNING id
     ), expired AS (
       DELETE FROM staff_sessions WHERE expires_at <= now() OR last_seen <= now() - interval '30 minutes'
     )
     INSERT INTO staff_sessions (staff_id, token_hash, expires_at)
     SELECT id, $2, now() + $3 * interval '1 second' FROM verified`,
    [user.password_hash, digest(token), cookieOptions.maxAge],
  );
  if (!inserted.rowCount) return { error: "invalid" } as const;
  return { token } as const;
}

export async function getStaff(token?: string, touch = true): Promise<{ id: number; email: string } | null> {
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  const valid = `s.staff_id = u.id AND s.token_hash = $1
       AND s.expires_at > now() AND s.last_seen > now() - interval '30 minutes'`;
  const { rows } = await db().query(
    touch
      ? `UPDATE staff_sessions AS s SET last_seen = now() FROM staff_users AS u WHERE ${valid} RETURNING u.id, u.email`
      : `SELECT u.id, u.email FROM staff_sessions s, staff_users u WHERE ${valid}`,
    [digest(token)],
  );
  return rows[0] ?? null;
}

export async function signOut(token?: string) {
  if (token) await db().query("DELETE FROM staff_sessions WHERE token_hash = $1", [digest(token)]);
}
