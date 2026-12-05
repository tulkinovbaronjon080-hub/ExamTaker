import "server-only";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { type Role, type User, users } from "@/db/schema";
import { homeFor, SESSION_COOKIE, SESSION_MAX_AGE, signSession, verifySession } from "./session-token";

export type CurrentUser = Pick<User, "id" | "name" | "email" | "role" | "mustChangePassword">;

export const PASSWORD_PAGE = "/account/password";

/** The signed-in user, re-read from the database so deleted users and role changes take effect. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const store = await cookies();
  const session = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      mustChangePassword: users.mustChangePassword,
    })
    .from(users)
    .where(eq(users.id, session.uid))
    .limit(1);
  return user ?? null;
}

/**
 * Use at the top of every protected page and server action.
 * A user whose password was set by someone else is sent to choose their own first.
 */
export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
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
  const token = await signSession({ uid: user.id, role: user.role });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: await overHttps(),
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function endSession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
