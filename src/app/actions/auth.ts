"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { fmt, type Messages } from "@/i18n";
import { getMessages } from "@/i18n/server";
import { endSession, getCurrentUser, PASSWORD_PAGE, startSession } from "@/lib/auth";
import { homeFor } from "@/lib/session-token";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

// Used when the email is unknown, so a failed login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

export type LoginState = { error?: string; email?: string };

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const t = (await getMessages()).login;
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { error: t.invalid, email };

  const [user] = await db.select().from(users).where(eq(users.email, parsed.data.email)).limit(1);
  const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) return { error: t.incorrect, email };

  await startSession(user);
  redirect(user.mustChangePassword ? PASSWORD_PAGE : homeFor(user.role));
}

const MIN_PASSWORD = 8;

/** The checks for a new password, with errors in the interface language. */
function changeSchema(t: Messages["account"]) {
  return z
    .object({
      current: z.string().min(1, t.errCurrentRequired),
      next: z.string().min(MIN_PASSWORD, fmt(t.errTooShort, { n: MIN_PASSWORD })).max(200),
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
