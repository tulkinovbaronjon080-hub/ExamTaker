"use server";

import { PASSWORD_MIN, TEMP_PASSWORD_MIN } from "@/lib/passwords";
import bcrypt from "bcryptjs";
import { and, asc, eq, inArray, ne, isNull } from "drizzle-orm";
import { refresh, revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { attempts, type CriteriaScores, loginFailures, ROLES, tests, users } from "@/db/schema";
import { hasStalled, normalizeGroup, parseGroups } from "@/lib/exam-rules";
import { parseDateTime } from "@/lib/time";
import { fmt, type Messages } from "@/i18n";
import { getLocale, getMessages } from "@/i18n/server";
import { queueAiCheck } from "@/lib/ai-grading";
import { loadAttemptWithTest, neverBegun, otherAttempts, syncExpiredSections } from "@/lib/attempts";
import { type CurrentUser, requireUser } from "@/lib/auth";
import { addressOf, mailConfigured, mailStop, type MailStop, sendMail } from "@/lib/mailer";
import { removeRecordings } from "@/lib/recordings";
import { canEmail, resultEmail, resultOf } from "@/lib/result-email";
import { defaultSubject, mayUseSubject, normalizeSubject, ownSubjects } from "@/lib/subject-rules";
import { allSubjects, subjectScope } from "@/lib/subjects";
import { isEmailLogin, normalizeLogin, parseStudentList, STUDENT_ID } from "@/lib/students";
import { generalTotal, usesPoints, overallFor, writingBand, writingRubric } from "@/lib/scoring";
import { testContentSchema } from "@/lib/test-schema";

const staff = () => requireUser(["admin", "teacher"]);

/** The test, if this member of staff works with its subject; otherwise they are sent to their own list. */
async function staffTest(testId: number) {
  const me = await staff();
  const [test] = await db.select().from(tests).where(eq(tests.id, testId));
  if (!test || !mayUseSubject(me, test.subject)) redirect("/admin/tests");
  return { me, test };
}

/** The same for one submission. */
async function staffAttempt(attemptId: number) {
  const me = await staff();
  const row = await loadAttemptWithTest(attemptId);
  if (!row || !mayUseSubject(me, row.test.subject)) redirect("/admin/attempts");
  return { me, ...row };
}

/* ------------------------------------------------------------------ */
/* Tests                                                                */
/* ------------------------------------------------------------------ */

export type SaveTestState = { ok?: boolean; errors?: string[]; savedAt?: number };

export async function saveTest(_prev: SaveTestState, formData: FormData): Promise<SaveTestState> {
  const user = await staff();
  const id = Number(formData.get("id")) || null;
  const before = id ? (await staffTest(id)).test : null;
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const published = formData.get("published") === "on";
  const showAnswers = formData.get("showAnswers") === "on";
  const shuffleOptions = formData.get("shuffleOptions") === "on";
  const shuffleQuestions = formData.get("shuffleQuestions") === "on";
  const requirePhoto = formData.get("requirePhoto") === "on";
  // The photo step is where the browser gets permission for the camera.
  const cameraWatch = requirePhoto && formData.get("cameraWatch") === "on";
  const accessCode = String(formData.get("accessCode") ?? "").trim().slice(0, 40) || null;
  const groupList = parseGroups(String(formData.get("groups") ?? ""));
  const t = (await getMessages()).editor;

  const errors: string[] = [];
  if (!title) errors.push("Title is required.");

  // Rules for students: attempt limit and opening times (clock time in the platform's zone).
  const maxRaw = String(formData.get("maxAttempts") ?? "").trim();
  const maxAttempts = maxRaw === "" ? null : Number(maxRaw);
  if (maxAttempts != null && !(Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 100)) {
    errors.push(t.errMaxAttempts);
  }
  const opensRaw = String(formData.get("opensAt") ?? "");
  const closesRaw = String(formData.get("closesAt") ?? "");
  const opensAt = parseDateTime(opensRaw);
  const closesAt = parseDateTime(closesRaw);
  if ((opensRaw && !opensAt) || (closesRaw && !closesAt)) errors.push(t.errDateTime);
  if (opensAt && closesAt && closesAt <= opensAt) errors.push(t.errWindow);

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
  // Left empty: the subject it had, else a teacher's own one, else the one its exam type suggests.
  const own = ownSubjects(user);
  const suggested = before?.subject ?? defaultSubject(parsed?.data?.format);
  const subject =
    normalizeSubject(String(formData.get("subject") ?? ""), await allSubjects()) || (own && !own.includes(suggested) ? own[0] : suggested);
  if (!mayUseSubject(user, subject)) errors.push(fmt(t.subjectNotYours, { list: (own ?? []).join(", ") }));
  if (errors.length || !parsed?.success) return { ok: false, errors };

  const values = {
    title,
    subject,
    description,
    published,
    showAnswers,
    shuffleOptions,
    shuffleQuestions,
    requirePhoto,
    cameraWatch,
    maxAttempts,
    opensAt,
    closesAt,
    accessCode,
    groups: groupList.length ? groupList : null,
    content: parsed.data,
    updatedAt: new Date(),
  };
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
  const { test } = await staffTest(testId);
  await db.update(tests).set({ published: !test.published }).where(eq(tests.id, testId));
  refresh();
}

/** A copy of a test to make a new variant from: unpublished, with no dates or code. */
export async function duplicateTest(testId: number) {
  const { me: user, test } = await staffTest(testId);
  const suffix = (await getMessages()).tests.copySuffix;
  const [created] = await db
    .insert(tests)
    .values({
      title: `${test.title} ${suffix}`.slice(0, 200),
      subject: test.subject,
      description: test.description,
      content: test.content,
      published: false,
      showAnswers: test.showAnswers,
      shuffleOptions: test.shuffleOptions,
      shuffleQuestions: test.shuffleQuestions,
      requirePhoto: test.requirePhoto,
      cameraWatch: test.cameraWatch,
      maxAttempts: test.maxAttempts,
      groups: test.groups,
      createdBy: user.id,
    })
    .returning({ id: tests.id });
  redirect(`/admin/tests/${created.id}`);
}

/** Puts a test in the bin: it and its submissions disappear everywhere, and can be brought back from the Tests page. */
export async function deleteTest(testId: number) {
  await staffTest(testId);
  await db.update(tests).set({ deletedAt: new Date(), published: false }).where(eq(tests.id, testId));
  redirect("/admin/tests");
}

/** Back from the bin, hidden from students until someone publishes it. */
export async function restoreTest(testId: number) {
  await staffTest(testId);
  await db.update(tests).set({ deletedAt: null }).where(eq(tests.id, testId));
  refresh();
}

/** Really gone, with every submission. Admins only, and only from the bin. */
export async function purgeTest(testId: number) {
  const me = await staff();
  if (me.role !== "admin") return;
  const [test] = await db.select({ deletedAt: tests.deletedAt }).from(tests).where(eq(tests.id, testId));
  if (!test?.deletedAt) return;
  const gone = await db.delete(attempts).where(eq(attempts.testId, testId)).returning({ id: attempts.id });
  await db.delete(tests).where(eq(tests.id, testId));
  await removeRecordings(gone.map((a) => a.id));
  refresh();
}

/* ------------------------------------------------------------------ */
/* Grading                                                              */
/* ------------------------------------------------------------------ */

const band = z.coerce.number().min(0).max(9);
const wholeBand = z.coerce.number().int().min(0).max(9);

/** "Check with AI" on one submission, or on every one in the filtered list. */
export async function requestAiCheck(attemptIds: number[]) {
  const me = await staff();
  const ids = z.array(z.number().int().positive()).max(5000).safeParse(attemptIds);
  if (!ids.success) return;
  const allowed = await db
    .select({ id: attempts.id })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(and(inArray(attempts.id, ids.data), subjectScope(me)));
  await queueAiCheck(allowed.map((a) => a.id), await getLocale());
  refresh();
}

export type EmailReport = { sent: number; failed: string[]; stop?: MailStop };

/**
 * Send these students their results. The button sends a long list a few at a time, so it can show how far it is
 * and no request runs too long. `stop`: nothing more can be sent now (wrong password, daily limit).
 */
export async function emailResults(attemptIds: number[]): Promise<EmailReport> {
  const me = await staff();
  const report: EmailReport = { sent: 0, failed: [] };
  const ids = z.array(z.number().int().positive()).max(10).safeParse(attemptIds);
  if (!ids.success || !mailConfigured()) return report;
  const [m, h] = await Promise.all([getMessages(), headers()]);
  const site = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const rows = await db
    .select({ attempt: attempts, test: tests, student: { name: users.name, login: users.login } })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .innerJoin(users, eq(attempts.userId, users.id))
    .where(and(inArray(attempts.id, ids.data), eq(users.role, "student"), subjectScope(me)));
  for (const { attempt, test, student } of rows) {
    if (!canEmail(attempt, test.content)) continue;
    try {
      const url = `${site}/student/results/${attempt.id}`;
      await sendMail(addressOf(student.login), resultEmail({ attempt, test, studentName: student.name, url, m }));
    } catch (e) {
      // The code only: the full message holds the student's address.
      console.error(`Result email for attempt ${attempt.id} failed: ${(e as { code?: string }).code ?? "-"} ${(e as { responseCode?: number }).responseCode ?? ""}`);
      report.stop = mailStop(e) ?? undefined;
      if (report.stop) return report;
      report.failed.push(student.name);
      continue;
    }
    report.sent++;
    await db
      .update(attempts)
      .set({ emailed: { at: Date.now(), result: resultOf(attempt, test.content) } })
      .where(eq(attempts.id, attempt.id));
  }
  return report;
}

export type GradeState = { ok?: boolean; error?: string };

/** "Save and grade next": the oldest other submission still waiting, or the waiting list when none is left. */
async function goToNextUngraded(after: number, me: CurrentUser): Promise<never> {
  const [next] = await db
    .select({ id: attempts.id })
    .from(attempts)
    .innerJoin(users, eq(attempts.userId, users.id))
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(and(eq(attempts.status, "submitted"), ne(attempts.id, after), eq(users.role, "student"), isNull(tests.deletedAt), subjectScope(me)))
    .orderBy(asc(attempts.submittedAt))
    .limit(1);
  redirect(next ? `/admin/attempts/${next.id}` : "/admin/attempts?status=submitted");
}

export async function gradeAttempt(_prev: GradeState, formData: FormData): Promise<GradeState> {
  const [teacher, m] = await Promise.all([staff(), getMessages()]);
  const t = m.grade;
  const row = await loadAttemptWithTest(Number(formData.get("attemptId")));
  if (!row || !mayUseSubject(teacher, row.test.subject)) return { error: t.errNotFound };
  const { attempt, test } = row;
  if (attempt.status === "in_progress") return { error: t.errInProgress };

  // General English: writing is marked out of points with the test's criteria.
  if (usesPoints(test.content) && test.content.writing) {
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
          writingCriteria: rubric,
          total: total ?? undefined,
          max,
          writingComment: String(formData.get("writingComment") ?? "").trim() || undefined,
          // From now on these are the teacher's marks, not the AI's.
          ai: undefined,
          aiAgain: undefined,
        },
        status: "graded",
        gradedBy: teacher.id,
        gradedAt: new Date(),
      })
      .where(eq(attempts.id, attempt.id));
    refresh();
    if (formData.get("next") === "1") await goToNextUngraded(attempt.id, teacher);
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
  if (formData.get("next") === "1") await goToNextUngraded(attempt.id, teacher);
  return { ok: true };
}

/**
 * Let the student take the test again: this attempt stays (with its result) but no longer
 * counts towards the test's attempt limit. Calling it again takes the permission back.
 */
export async function allowRetake(attemptId: number, allow: boolean) {
  await staffAttempt(attemptId);
  await db
    .update(attempts)
    .set({ retakeAllowed: allow })
    .where(and(eq(attempts.id, attemptId), ne(attempts.status, "in_progress")));
  refresh();
}

/**
 * A student stopped between two sections and did not come back: submit what there is, or remove the attempt.
 * Removing is for an attempt in which no section was begun, or a student who has handed in another test since
 * (the teacher gave them another version). Nothing happens if they have just gone on.
 */
export async function closeStalled(attemptId: number, remove: boolean) {
  const row = await staffAttempt(attemptId);
  if (row.attempt.status === "in_progress" && hasStalled(row.attempt)) {
    const none = neverBegun(row.attempt, row.test.content);
    if (!remove) {
      if (!none) await syncExpiredSections(row.attempt, row.test.content, true);
    } else if (none || (await otherAttempts([{ ...row.attempt, subject: row.test.subject }])).some((o) => o.status !== "in_progress")) {
      const gone = await db
        .delete(attempts)
        .where(and(eq(attempts.id, attemptId), eq(attempts.status, "in_progress"), isNull(attempts.sectionStartedAt)))
        .returning({ id: attempts.id });
      if (gone.length) await removeRecordings([attemptId]);
    }
  }
  refresh();
}

export async function deleteAttempt(attemptId: number) {
  await staffAttempt(attemptId);
  await db.delete(attempts).where(eq(attempts.id, attemptId));
  await removeRecordings([attemptId]);
  redirect("/admin/attempts");
}

/* ------------------------------------------------------------------ */
/* Users                                                                */
/* ------------------------------------------------------------------ */

/**
 * New-account checks, with errors in the interface language.
 * Staff sign in with an email; students with their student ID (or an email).
 */
const newUserSchema = (t: Messages["users"]) =>
  z
    .object({
      name: z.string().trim().min(2, t.errName),
      login: z.string().transform(normalizeLogin),
      password: z.string(),
      role: z.enum(ROLES),
    })
    .superRefine((d, ctx) => {
      const email = isEmailLogin(d.login);
      if (d.role !== "student" && !(email && z.email().safeParse(d.login).success)) {
        ctx.addIssue({ code: "custom", message: t.errStaffEmail });
      } else if (d.role === "student" && !(email ? z.email().safeParse(d.login).success : STUDENT_ID.test(d.login))) {
        ctx.addIssue({ code: "custom", message: t.errLogin });
      } else if (d.password !== "" && d.password.length < TEMP_PASSWORD_MIN) {
        ctx.addIssue({ code: "custom", message: t.errPassword });
      } else if (d.password === "" && (d.role !== "student" || email)) {
        // Only a student ID can stand in for the first password.
        ctx.addIssue({ code: "custom", message: t.errPassword });
      }
    });

export type UserFormState = { ok?: boolean; error?: string };

export async function createUser(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const [me, m] = await Promise.all([staff(), getMessages()]);
  const t = m.users;
  const parsed = newUserSchema(t).safeParse({
    name: formData.get("name") ?? "",
    login: formData.get("login") ?? "",
    password: formData.get("password") ?? "",
    role: formData.get("role") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, login, role } = parsed.data;
  if (me.role !== "admin" && role !== "student") return { error: t.errTeacherOnlyStudents };

  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.login, login));
  if (exists) return { error: t.errExists };

  // No password typed for a student: their student ID is the first one, and they must change it.
  const idAsPassword = parsed.data.password === "";
  // A password the user keeps follows the same rule as one they choose themselves.
  if (!idAsPassword && formData.get("mustChange") !== "on" && parsed.data.password.length < PASSWORD_MIN) {
    return { error: fmt(t.errPasswordKept, { n: PASSWORD_MIN }) };
  }
  await db.insert(users).values({
    name,
    login,
    role,
    passwordHash: await bcrypt.hash(idAsPassword ? login : parsed.data.password, 10),
    mustChangePassword: idAsPassword || formData.get("mustChange") === "on",
    groupName: role === "student" ? normalizeGroup(String(formData.get("group") ?? "")).slice(0, 40) || null : null,
  });
  refresh();
  return { ok: true };
}

export type ImportStudentsState = {
  ok?: boolean;
  error?: string;
  created?: number;
  /** Student IDs that already have an account (left unchanged). */
  existing?: string[];
  /** Lines that could not be read. */
  unreadable?: { line: number; text: string }[];
  /** IDs listed more than once (added once). */
  duplicates?: string[];
};

/**
 * Staff add many students at once from a pasted list ("ID  Full name" per line, e.g. copied
 * from Excel). Each student's first password is their student ID (they must choose their own at
 * first sign-in), or one password given for the whole list. Existing accounts keep their password.
 */
export async function importStudents(_prev: ImportStudentsState, formData: FormData): Promise<ImportStudentsState> {
  const [, m] = await Promise.all([staff(), getMessages()]);
  const { students, errors, duplicates } = parseStudentList(String(formData.get("list") ?? ""));
  if (students.length === 0) return { error: m.users.bulkEmpty, unreadable: errors };
  const shared = String(formData.get("password") ?? "");
  if (shared && shared.length < TEMP_PASSWORD_MIN) return { error: m.users.errPassword };
  if (shared && formData.get("mustChange") !== "on" && shared.length < PASSWORD_MIN) {
    return { error: fmt(m.users.errPasswordKept, { n: PASSWORD_MIN }) };
  }

  const ids = students.map((s) => s.studentId);
  const taken = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await db
      .select({ login: users.login })
      .from(users)
      .where(inArray(users.login, ids.slice(i, i + 500)));
    for (const r of rows) taken.add(r.login);
  }
  const fresh = students.filter((s) => !taken.has(s.studentId));
  // Optional group for everyone in the list; students who already have an account move to it too.
  const groupName = normalizeGroup(String(formData.get("group") ?? "")).slice(0, 40) || null;
  if (groupName && taken.size) {
    const existing = [...taken];
    for (let i = 0; i < existing.length; i += 500) {
      await db
        .update(users)
        .set({ groupName })
        .where(and(inArray(users.login, existing.slice(i, i + 500)), eq(users.role, "student")));
    }
  }

  // Optional password for everyone in the list (otherwise each student's ID). The staff member
  // decides whether students must choose their own at first sign-in; with the ID they always must.
  const mustChange = !shared || formData.get("mustChange") === "on";
  const sharedHash = shared ? await bcrypt.hash(shared, 10) : null;

  // The ID as first password is public knowledge and must be changed, so a lighter hash is enough
  // and keeps a few hundred students within a few seconds.
  const values = [];
  for (const s of fresh) {
    values.push({
      name: s.name,
      login: s.studentId,
      role: "student" as const,
      passwordHash: sharedHash ?? (await bcrypt.hash(s.studentId, 8)),
      mustChangePassword: mustChange,
      groupName,
    });
  }
  for (let i = 0; i < values.length; i += 100) {
    await db.insert(users).values(values.slice(i, i + 100)).onConflictDoNothing();
  }
  refresh();
  return { ok: true, created: values.length, existing: [...taken], unreadable: errors, duplicates };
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
  const [target, me] = await Promise.all([manageableUser(userId), staff()]);
  // Their results go too, so a teacher of one subject cannot delete a student with results in another.
  const taken = target
    ? await db.selectDistinct({ subject: tests.subject }).from(attempts).innerJoin(tests, eq(attempts.testId, tests.id)).where(eq(attempts.userId, target.id))
    : [];
  if (target && taken.every((x) => mayUseSubject(me, x.subject))) {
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
  if (password.length < TEMP_PASSWORD_MIN) return { error: m.users.errPassword };
  // The user knows only the password the staff member gave them: they choose their own at next sign-in.
  await db
    .update(users)
    .set({ passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true })
    .where(eq(users.id, target.id));
  // A login locked after too many wrong passwords opens again with the new one.
  await db.delete(loginFailures).where(eq(loginFailures.login, target.login));
  return { ok: true };
}

/** Admins choose a teacher's subjects (none ticked = all of them). */
export async function setUserSubjects(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const [me, target, m, known] = await Promise.all([staff(), manageableUser(Number(formData.get("userId"))), getMessages(), allSubjects()]);
  if (me.role !== "admin" || target?.role !== "teacher") return { error: m.users.errCantChange };
  const chosen = formData.getAll("subjects").map(String);
  const subjects = [...new Set([...known, ...(target.subjects ?? [])])].filter((s) => chosen.includes(s));
  await db.update(users).set({ subjects: subjects.length ? subjects : null }).where(eq(users.id, target.id));
  refresh();
  return { ok: true };
}

/** Move a student to a group (empty = no group). */
export async function setUserGroup(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const [target, m] = await Promise.all([manageableUser(Number(formData.get("userId"))), getMessages()]);
  if (!target || target.role !== "student") return { error: m.users.errCantChange };
  const groupName = normalizeGroup(String(formData.get("group") ?? "")).slice(0, 40) || null;
  await db.update(users).set({ groupName }).where(eq(users.id, target.id));
  refresh();
  return { ok: true };
}
