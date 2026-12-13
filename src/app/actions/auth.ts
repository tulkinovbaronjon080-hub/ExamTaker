"use server";

import { PASSWORD_MIN } from "@/lib/passwords";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { type LoginFailure, loginFailures, users } from "@/db/schema";
import { fmt, type Messages } from "@/i18n";
import { getMessages } from "@/i18n/server";
import { endSession, getCurrentUser, PASSWORD_PAGE, startSession } from "@/lib/auth";
import { homeFor } from "@/lib/session-token";
import { normalizeLogin } from "@/lib/students";

// Staff sign in with their email, students with their student ID.
const loginSchema = z.object({
  login: z.string().transform(normalizeLogin).pipe(z.string().min(3).max(200)),
  password: z.string().min(1),
});

// Used when the email is unknown, so a failed login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

export type LoginState = { error?: string; login?: string };

/** Wrong passwords allowed within the window before the login is locked for a while. */
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;
/** Short: someone may lock a classmate out on purpose just before the exam. */
const LOCK_MINUTES = 5;

/** Count a failed sign-in; returns true when this one locks the login. */
async function recordFailure(login: string, previous: LoginFailure | undefined, now: Date): Promise<boolean> {
  // A new count starts once the window has passed or an earlier lock has run out.
  const fresh = !previous || now.getTime() - previous.firstAt.getTime() > WINDOW_MS || previous.lockedUntil != null;
  const count = fresh ? 1 : previous.count + 1;
  const lockedUntil = count >= MAX_FAILURES ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null;
  const firstAt = fresh ? now : previous.firstAt;
  await db
    .insert(loginFailures)
    .values({ login, count, firstAt, lockedUntil })
    .onConflictDoUpdate({ target: loginFailures.login, set: { count, firstAt, lockedUntil } });
  return lockedUntil != null;
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const t = (await getMessages()).login;
  const parsed = loginSchema.safeParse({ login: formData.get("login") ?? "", password: formData.get("password") ?? "" });
  const login = String(formData.get("login") ?? "");
  if (!parsed.success) return { error: t.invalid, login };

  const key = parsed.data.login;
  const now = new Date();
  const [failure] = await db.select().from(loginFailures).where(eq(loginFailures.login, key)).limit(1);
  if (failure?.lockedUntil && failure.lockedUntil > now) {
    return { error: fmt(t.locked, { n: Math.ceil((failure.lockedUntil.getTime() - now.getTime()) / 60_000) }), login };
  }

  const [user] = await db.select().from(users).where(eq(users.login, key)).limit(1);
  const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    const locked = await recordFailure(key, failure, now);
    return { error: locked ? fmt(t.locked, { n: LOCK_MINUTES }) : t.incorrect, login };
  }

  if (failure) await db.delete(loginFailures).where(eq(loginFailures.login, key));
  await startSession(user);
  redirect(user.mustChangePassword ? PASSWORD_PAGE : homeFor(user.role));
}


/** The checks for a new password, with errors in the interface language. */
function changeSchema(t: Messages["account"]) {
  return z
    .object({
      current: z.string().min(1, t.errCurrentRequired),
      next: z.string().min(PASSWORD_MIN, fmt(t.errTooShort, { n: PASSWORD_MIN })).max(200),
      confirm: z.string(),
    })
    .refine((d) => d.next === d.confirm, { message: t.errMismatch, path: ["confirm"] })
    .refine((d) => d.next !== d.current, { message: t.errSame });
}

export type PasswordState = { error?: string; ok?: boolean };

/** Any signed-in user changes their own password (required after a demo seed or an admin reset). */
export async function changePassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  // Students keep the password the staff gave them, unless staff asked them to choose their own.
  if (me.role === "student" && !me.mustChangePassword) redirect(homeFor(me.role));
  const t = (await getMessages()).account;
  const parsed = changeSchema(t).safeParse({
    current: formData.get("current") ?? "",
    next: formData.get("next") ?? "",
    confirm: formData.get("confirm") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, me.id));
  if (!row || !(await bcrypt.compare(parsed.data.current, row.hash))) {
    return { error: t.errWrongCurrent };
  }
  await db
    .update(users)
    .set({ passwordHash: await bcrypt.hash(parsed.data.next, 10), mustChangePassword: false })
    .where(eq(users.id, me.id));

  if (me.mustChangePassword) redirect(homeFor(me.role));
  return { ok: true };
}

export async function logout() {
  await endSession();
  redirect("/login");
}
