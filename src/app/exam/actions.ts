"use server";

import { and, count, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { attemptPhotos, attempts, type SectionKey, SECTIONS, tests, users } from "@/db/schema";
import { fmt } from "@/i18n";
import { dateFormatter, getLocale, getMessages } from "@/i18n/server";
import { scheduleAiGrading } from "@/lib/ai-grading";
import { type CameraKind, isCameraKind } from "@/lib/camera-watch";
import { photoMissing } from "@/lib/exam-photo";
import { availability, codeMatches, photoFromDataUrl } from "@/lib/exam-rules";
import {
  advanceSection,
  availableSections,
  countsTowardsLimit,
  isLate,
  loadAttemptWithTest,
  mergeAnswers,
  openSection,
  syncExpiredSections,
} from "@/lib/attempts";
import { requireUser } from "@/lib/auth";
import { mayUseSubject } from "@/lib/subject-rules";

/** Load an attempt that belongs to the signed-in user. */
async function ownAttempt(attemptId: number) {
  const user = await requireUser();
  const row = await loadAttemptWithTest(attemptId);
  if (!row || row.attempt.userId !== user.id) throw new Error("Attempt not found");
  return { ...row, user };
}

function isSection(value: unknown): value is SectionKey {
  return typeof value === "string" && (SECTIONS as readonly string[]).includes(value);
}

export type StartState = { error?: string };

/**
 * Start a new attempt, or resume the one already in progress for this test.
 * Students must be in one of the test's groups, within its opening times, under its attempt
 * limit, and give its access code when it has one. Staff can always start (to try a test out).
 */
export async function startAttempt(_prev: StartState, formData: FormData): Promise<StartState> {
  const user = await requireUser();
  const testId = Number(formData.get("testId"));
  const [test] = await db.select().from(tests).where(eq(tests.id, testId)).limit(1);
  const [m, formatDate] = await Promise.all([getMessages(), dateFormatter()]);
  const t = m.student;
  if (!test || (user.role === "student" ? !test.published : !mayUseSubject(user, test.subject))) return { error: t.notAvailable };

  const [existing] = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(and(eq(attempts.testId, testId), eq(attempts.userId, user.id), eq(attempts.status, "in_progress")))
    .limit(1);
  if (existing) redirect(`/exam/${existing.id}`);

  if (user.role === "student") {
    const [[me], [{ used }]] = await Promise.all([
      db.select({ groupName: users.groupName }).from(users).where(eq(users.id, user.id)),
      db
        .select({ used: count() })
        .from(attempts)
        .where(and(eq(attempts.testId, testId), eq(attempts.userId, user.id), countsTowardsLimit)),
    ]);
    const a = availability(test, me?.groupName ?? null, used);
    if (a.state === "hidden") return { error: t.notAvailable };
    if (a.state === "upcoming") return { error: fmt(t.opensAt, { time: formatDate(a.opensAt) }) };
    if (a.state === "closed") return { error: t.closed };
    if (a.state === "used_up") return { error: t.usedUp };
    if (!codeMatches(test.accessCode, String(formData.get("code") ?? ""))) return { error: t.wrongCode };
  }

  const [created] = await db
    .insert(attempts)
    .values({ testId, userId: user.id, currentSection: availableSections(test.content)[0], shuffleQuestions: test.shuffleQuestions })
    .returning({ id: attempts.id });
  redirect(`/exam/${created.id}`);
}

/** The photo taken before the first section, for tests that ask for one. */
export async function savePhoto(attemptId: number, dataUrl: string): Promise<{ ok: boolean }> {
  const { attempt, test, user } = await ownAttempt(attemptId);
  const jpeg = photoFromDataUrl(dataUrl);
  if (!jpeg) return { ok: false };
  if (await photoMissing(attempt, test, user.role)) {
    await db.insert(attemptPhotos).values({ attemptId, jpeg, takenAt: new Date() }).onConflictDoNothing();
  }
  refresh();
  return { ok: true };
}

/** The candidate pressed "Start" on a section's instruction screen: the clock starts now. */
export async function beginSection(attemptId: number, section: SectionKey) {
  const { attempt, test, user } = await ownAttempt(attemptId);
  // The page shows the camera step first; this stops a request that skips it.
  if (await photoMissing(attempt, test, user.role)) return refresh();
  // The test has closed: the page submits what there is.
  if (isLate(attempt, test, user.role)) return refresh();
  if (attempt.status === "in_progress" && attempt.currentSection === section && !attempt.sectionStartedAt) {
    await db
      .update(attempts)
      .set({ sectionStartedAt: new Date(), lastSeenAt: new Date() })
      .where(and(eq(attempts.id, attemptId), eq(attempts.currentSection, section)));
  }
  refresh();
}

/** Autosave. Returns ok:false once the section has closed so the client can reload. */
export async function saveAnswers(attemptId: number, section: SectionKey, answers: Record<string, string>) {
  if (!isSection(section)) return { ok: false };
  const { attempt, test } = await ownAttempt(attemptId);
  const { ok } = await mergeAnswers(attempt, test.content, section, answers);
  return { ok, savedAt: Date.now() };
}

/**
 * The exam page is open and in view. Sent once a minute, so the Live page's "Last active" stays current
 * while a student reads or listens without changing an answer (answers update it too, when saved).
 */
export async function heartbeat(attemptId: number) {
  const { attempt } = await ownAttempt(attemptId);
  if (attempt.status !== "in_progress" || !attempt.sectionStartedAt) return;
  await db.update(attempts).set({ lastSeenAt: new Date() }).where(eq(attempts.id, attemptId));
}

/**
 * The student left the exam page (another tab or program) while a section was running.
 * Counted for the teacher; the exam itself goes on.
 */
export async function reportLeave(attemptId: number) {
  const { attempt } = await ownAttempt(attemptId);
  if (attempt.status !== "in_progress" || !attempt.sectionStartedAt) return;
  await db
    .update(attempts)
    .set({ leftCount: sql`coalesce(${attempts.leftCount}, 0) + 1`, lastSeenAt: new Date() })
    .where(eq(attempts.id, attemptId));
}

/** The camera check warned the student (or could not run). Counted for the teacher; the exam itself goes on. */
export async function reportCamera(attemptId: number, kind: CameraKind) {
  if (!isCameraKind(kind)) return;
  const { attempt, test } = await ownAttempt(attemptId);
  if (!test.cameraWatch || attempt.status !== "in_progress" || !attempt.sectionStartedAt) return;
  const path = `$.${kind}`;
  const now = sql`coalesce(${attempts.cameraWarnings}, '{}')`;
  await db
    .update(attempts)
    // Added up in the database, so two warnings at the same moment both count.
    .set({ cameraWarnings: sql`json_set(${now}, ${path}, coalesce(json_extract(${now}, ${path}), 0) + 1)` })
    .where(eq(attempts.id, attemptId));
}

/** Go to another section of an exam with one time for everything; the answers of the section being left are saved first. */
export async function goToSection(attemptId: number, section: SectionKey, to: SectionKey, answers: Record<string, string>) {
  if (!isSection(section) || !isSection(to)) return;
  const { attempt, test } = await ownAttempt(attemptId);
  const { attempt: saved } = await mergeAnswers(attempt, test.content, section, answers);
  await openSection(saved, test.content, to);
  refresh();
}

/** Finish the current section (button or timer) and move on. */
export async function finishSection(attemptId: number, section: SectionKey, answers: Record<string, string>) {
  if (!isSection(section)) return;
  const row = await ownAttempt(attemptId);
  const { attempt: saved } = await mergeAnswers(row.attempt, row.test.content, section, answers);

  let attempt = saved;
  if (attempt.status === "in_progress" && attempt.currentSection === section) {
    attempt = await advanceSection(attempt, row.test.content);
  }
  attempt = await syncExpiredSections(attempt, row.test.content);

  if (attempt.status !== "in_progress") {
    await scheduleAiGrading(attempt, row.test.content, await getLocale());
    redirect(`/student/results/${attemptId}`);
  }
  refresh();
}
