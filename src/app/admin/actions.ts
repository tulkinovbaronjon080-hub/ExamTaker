"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { attempts, type CriteriaScores, ROLES, tests, users } from "@/db/schema";
import { fmt, type Messages } from "@/i18n";
import { getMessages } from "@/i18n/server";
import { loadAttemptWithTest } from "@/lib/attempts";
import { requireUser } from "@/lib/auth";
import { removeRecordings } from "@/lib/recordings";
import { generalTotal, isGeneral, overallFor, writingBand, writingRubric } from "@/lib/scoring";
import { testContentSchema } from "@/lib/test-schema";

const staff = () => requireUser(["admin", "teacher"]);

/* ------------------------------------------------------------------ */
/* Tests                                                                */
/* ------------------------------------------------------------------ */

export type SaveTestState = { ok?: boolean; errors?: string[]; savedAt?: number };

export async function saveTest(_prev: SaveTestState, formData: FormData): Promise<SaveTestState> {
  const user = await staff();
  const id = Number(formData.get("id")) || null;
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const published = formData.get("published") === "on";
  const showAnswers = formData.get("showAnswers") === "on";

  const errors: string[] = [];
  if (!title) errors.push("Title is required.");

  let json: unknown;
  try {
    json = JSON.parse(String(formData.get("content") ?? ""));
  } catch (e) {
    errors.push(`Content is not valid JSON: ${(e as Error).message}`);
  }

  const parsed = json === undefined ? null : testContentSchema.safeParse(json);
  if (parsed && !parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 15)) {
      errors.push(`${issue.path.join(".") || "content"}: ${issue.message}`);
    }
  }
  if (errors.length || !parsed?.success) return { ok: false, errors };

  const values = { title, description, published, showAnswers, content: parsed.data, updatedAt: new Date() };
  if (id) {
    await db.update(tests).set(values).where(eq(tests.id, id));
    revalidatePath("/admin/tests");
    return { ok: true, savedAt: Date.now() };
  }
  const [created] = await db
    .insert(tests)
    .values({ ...values, createdBy: user.id })
    .returning({ id: tests.id });
  redirect(`/admin/tests/${created.id}`);
}

export async function togglePublished(testId: number) {
  await staff();
  const [t] = await db.select({ published: tests.published }).from(tests).where(eq(tests.id, testId));
  if (t) await db.update(tests).set({ published: !t.published }).where(eq(tests.id, testId));
  refresh();
}

export async function deleteTest(testId: number) {
  await staff();
  const gone = await db.delete(attempts).where(eq(attempts.testId, testId)).returning({ id: attempts.id });
  await db.delete(tests).where(eq(tests.id, testId));
  await removeRecordings(gone.map((a) => a.id));
  redirect("/admin/tests");
}

/* ------------------------------------------------------------------ */
/* Grading                                                              */
/* ------------------------------------------------------------------ */

const band = z.coerce.number().min(0).max(9);
const wholeBand = z.coerce.number().int().min(0).max(9);

export type GradeState = { ok?: boolean; error?: string };

export async function gradeAttempt(_prev: GradeState, formData: FormData): Promise<GradeState> {
  const [teacher, m] = await Promise.all([staff(), getMessages()]);
  const t = m.grade;
  const row = await loadAttemptWithTest(Number(formData.get("attemptId")));
  if (!row) return { error: t.errNotFound };
  const { attempt, test } = row;
  if (attempt.status === "in_progress") return { error: t.errInProgress };

  // General English: writing is marked out of points with the test's criteria.
  if (isGeneral(test.content) && test.content.writing) {
    const rubric = writingRubric(test.content);
    const scores: number[] = [];
    for (const [i, c] of rubric.entries()) {
      const raw = formData.get(`wr_${i}`);
      const v = z.coerce.number().min(0).max(c.max).safeParse(raw);
      if (raw == null || raw === "" || !v.success || (v.data * 2) % 1 !== 0) {
        return { error: fmt(t.errRubric, { name: c.name, max: c.max }) };
      }
      scores.push(v.data);
    }
    const points = { ...attempt.feedback.points, writing: scores.reduce((s, x) => s + x, 0) };
    const { total, max } = generalTotal(test.content, points);
    await db
      .update(attempts)
      .set({
        feedback: {
          ...attempt.feedback,
          points,
          writingRubric: scores,
          total: total ?? undefined,
          max,
          writingComment: String(formData.get("writingComment") ?? "").trim() || undefined,
        },
        status: "graded",
        gradedBy: teacher.id,
        gradedAt: new Date(),
      })
      .where(eq(attempts.id, attempt.id));
    refresh();
    return { ok: true };
  }

  const readTask = (prefix: string): CriteriaScores | undefined => {
    const raw = ["ta", "cc", "lr", "gra"].map((k) => formData.get(`${prefix}_${k}`));
    if (raw.every((v) => v == null || v === "")) return undefined;
    const parsed = raw.map((v) => wholeBand.safeParse(v));
    if (parsed.some((p) => !p.success)) throw new Error("bad");
    const [ta, cc, lr, gra] = parsed.map((p) => p.data!);
    return { ta, cc, lr, gra };
  };

  let task1: CriteriaScores | undefined;
  let task2: CriteriaScores | undefined;
  try {
    task1 = readTask("t1");
    task2 = readTask("t2");
  } catch {
    return { error: t.errWholeBand };
  }

  const tasks = test.content.writing?.tasks.length ?? 0;
  if ((tasks >= 1 && !task1) || (tasks >= 2 && !task2)) {
    return { error: t.errAllCriteria };
  }

  // Speaking is only graded when the test includes a Speaking section (recorded on the computer).
  const hasSpeaking = Boolean(test.content.speaking);
  const speakingRaw = hasSpeaking ? String(formData.get("speaking") ?? "").trim() : "";
  if (hasSpeaking && speakingRaw === "") return { error: t.errSpeakingMissing };
  const speaking = speakingRaw === "" ? null : band.safeParse(speakingRaw);
  if (speaking && (!speaking.success || (speaking.data * 2) % 1 !== 0)) {
    return { error: t.errSpeakingRange };
  }

  const wBand = writingBand(task1, task2);
  const sBand = speaking ? speaking.data : null;

  await db
    .update(attempts)
    .set({
      writingBand: wBand,
      speakingBand: sBand,
      overallBand: overallFor(test.content, {
        listeningBand: attempt.listeningBand,
        readingBand: attempt.readingBand,
        writingBand: wBand,
        speakingBand: sBand,
      }),
      feedback: {
        task1,
        task2,
        writingComment: String(formData.get("writingComment") ?? "").trim() || undefined,
        speakingComment: String(formData.get("speakingComment") ?? "").trim() || undefined,
      },
      status: "graded",
      gradedBy: teacher.id,
      gradedAt: new Date(),
    })
    .where(eq(attempts.id, attempt.id));

  refresh();
  return { ok: true };
}

export async function deleteAttempt(attemptId: number) {
  await staff();
  await db.delete(attempts).where(eq(attempts.id, attemptId));
  await removeRecordings([attemptId]);
  redirect("/admin/attempts");
}

/* ------------------------------------------------------------------ */
/* Users                                                                */
/* ------------------------------------------------------------------ */

/** New-account checks, with errors in the interface language. */
const newUserSchema = (t: Messages["users"]) =>
  z.object({
    name: z.string().trim().min(2, t.errName),
    email: z.string().trim().toLowerCase().email(t.errEmail),
    password: z.string().min(6, t.errPassword),
    role: z.enum(ROLES),
  });

export type UserFormState = { ok?: boolean; error?: string };

export async function createUser(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const [me, m] = await Promise.all([staff(), getMessages()]);
  const t = m.users;
  const parsed = newUserSchema(t).safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    role: formData.get("role"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, email, password, role } = parsed.data;
  if (me.role !== "admin" && role !== "student") return { error: t.errTeacherOnlyStudents };

  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists) return { error: t.errExists };

  await db.insert(users).values({
    name,
    email,
    role,
    passwordHash: await bcrypt.hash(password, 10),
    mustChangePassword: formData.get("mustChange") === "on",
  });
  refresh();
  return { ok: true };
}

/** Teachers may only manage students; admins manage everyone except themselves. */
async function manageableUser(userId: number) {
  const me = await staff();
  const [target] = await db.select().from(users).where(eq(users.id, userId));
  if (!target || target.id === me.id) return null;
  if (me.role !== "admin" && target.role !== "student") return null;
  return target;
}

export async function deleteUser(userId: number) {
  const target = await manageableUser(userId);
  if (target) {
    const gone = await db.delete(attempts).where(eq(attempts.userId, target.id)).returning({ id: attempts.id });
    await db.delete(users).where(eq(users.id, target.id));
    await removeRecordings(gone.map((a) => a.id));
  }
  refresh();
}

export async function resetPassword(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const [target, m] = await Promise.all([manageableUser(Number(formData.get("userId"))), getMessages()]);
  if (!target) return { error: m.users.errCantChange };
  const password = String(formData.get("password") ?? "");
  if (password.length < 6) return { error: m.users.errPassword };
  // The user knows only the password the staff member gave them: they choose their own at next sign-in.
  await db
    .update(users)
    .set({ passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true })
    .where(eq(users.id, target.id));
  return { ok: true };
}
