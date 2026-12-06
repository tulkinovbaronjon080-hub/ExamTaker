import { jwtVerify, SignJWT } from "jose";
import type { Role } from "@/db/schema";

/** Edge-safe session token helpers (used by proxy.ts and server code). */

export const SESSION_COOKIE = "ielts_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

/** sid: students only — which sign-in this is, so a newer sign-in elsewhere replaces it. */
export type SessionPayload = { uid: number; role: Role; sid?: string };

function getSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET must be set (at least 32 characters) in production.");
    }
    return new TextEncoder().encode("dev-only-insecure-secret-change-me-0123456789");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT(payload.sid ? { role: payload.role, sid: payload.sid } : { role: payload.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(payload.uid))
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(getSecret());
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecret(), { algorithms: ["HS256"] });
    const uid = Number(payload.sub);
    const role = payload.role as Role;
    if (!Number.isInteger(uid) || !["admin", "teacher", "student"].includes(role)) return null;
    const sid = typeof payload.sid === "string" ? payload.sid : undefined;
    return { uid, role, sid };
  } catch {
    return null;
  }
}

export function homeFor(role: Role): string {
  return role === "student" ? "/student" : "/admin";
}
