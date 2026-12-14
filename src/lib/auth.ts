import "server-only";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { type Role, type User, users } from "@/db/schema";
import { homeFor, SESSION_COOKIE, sessionMaxAge, signSession, verifySession } from "./session-token";

export type CurrentUser = Pick<User, "id" | "name" | "login" | "role" | "mustChangePassword" | "subjects">;

export const PASSWORD_PAGE = "/account/password";

/**
 * The session cookie's user, re-read from the database so deleted users and role changes take effect.
 * `ended`: the cookie is valid but no longer counts (the student signed in on another computer,
 * or the account was deleted).
 */
async function readSession(): Promise<{ user: CurrentUser | null; ended: false | "elsewhere" | "gone" }> {
  const store = await cookies();
  const session = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!session) return { user: null, ended: false };
  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      login: users.login,
      role: users.role,
      mustChangePassword: users.mustChangePassword,
      subjects: users.subjects,
      sessionId: users.sessionId,
    })
    .from(users)
    .where(eq(users.id, session.uid))
    .limit(1);
  if (!row) return { user: null, ended: "gone" };
  const { sessionId, ...user } = row;
  // One computer at a time for students: only the latest sign-in is valid.
  if (user.role === "student" && sessionId && session.sid !== sessionId) return { user: null, ended: "elsewhere" };
  return { user, ended: false };
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  return (await readSession()).user;
}

/** Send someone whose session no longer counts to the sign-in page, clearing the old cookie. */
async function signedOut(reason: "elsewhere" | "gone"): Promise<never> {
  const store = await cookies();
  try {
    // Allowed in server actions and route handlers…
    store.delete(SESSION_COOKIE);
  } catch {
    // …but not while rendering a page: a route handler clears it instead.
    redirect(`/api/signed-out?reason=${reason}`);
  }
  redirect(`/login?reason=${reason}`);
}

/**
 * Use at the top of every protected page and server action.
 * A user whose password was set by someone else is sent to choose their own first.
 */
export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const { user, ended } = await readSession();
  if (ended) return signedOut(ended);
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect(PASSWORD_PAGE);
  if (roles && !roles.includes(user.role)) redirect(homeFor(user.role));
  return user;
}

/**
 * Whether this request reached us over HTTPS (directly or through a reverse proxy).
 * A Secure cookie sent over plain HTTP (e.g. http://192.168.1.10:3000 in a classroom)
 * is dropped by the browser, so nobody could sign in.
 */
async function overHttps(): Promise<boolean> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim();
  if (proto) return proto === "https";
  return (h.get("origin") ?? h.get("referer") ?? "").startsWith("https://");
}

export async function startSession(user: Pick<User, "id" | "role">) {
  // Students: a new sign-in id replaces the previous one, which signs out any other computer.
  let sid: string | undefined;
  if (user.role === "student") {
    sid = crypto.randomUUID();
    await db.update(users).set({ sessionId: sid }).where(eq(users.id, user.id));
  }
  const token = await signSession({ uid: user.id, role: user.role, sid });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: await overHttps(),
    path: "/",
    maxAge: sessionMaxAge(user.role),
  });
}

export async function endSession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
