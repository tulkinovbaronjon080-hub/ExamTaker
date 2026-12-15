import "server-only";
import { and, asc, eq, inArray, isNull, ne, notInArray, or } from "drizzle-orm";
import { db } from "@/db";
import { type Attempt, attempts, type Role, SECTIONS, type SectionKey, type Test, tests, users } from "@/db/schema";
import {
  autoPoints,
  generalTotal,
  usesPoints,
  listeningBand,
  markListening,
  markReading,
  needsTeacher,
  overallFor,
  readingBand,
} from "./scoring";
import { tooLateToContinue } from "./exam-rules";
import { examMinutes, type TestContent } from "./test-schema";

/** Answers saved this long after the deadline are still accepted (slow networks). */
export const SAVE_GRACE_MS = 30_000;

export const SECTION_PREFIX: Record<SectionKey, string> = {
  listening: "L",
  reading: "R",
  grammar: "G",
  vocabulary: "V",
  mcq: "M",
  writing: "W",
  speaking: "S",
};

/** Finished attempts that count towards a test's limit (a teacher can allow a retake). */
export const countsTowardsLimit = and(
  ne(attempts.status, "in_progress"),
  or(isNull(attempts.retakeAllowed), eq(attempts.retakeAllowed, false)),
);

/** Server clock, sent to the browser so its countdown can correct for a wrong local clock. */
export function serverNow(): number {
  return Date.now();
}

export function availableSections(content: TestContent): SectionKey[] {
  return SECTIONS.filter((s) => content[s] != null);
}

export function sectionDurationMs(content: TestContent, section: SectionKey): number {
  return (content[section]?.durationMinutes ?? 0) * 60_000;
}

/** When the running clock ends: the section's, or with one time for the whole exam, the exam's (see advanceSection). */
export function sectionDeadline(attempt: Attempt, content: TestContent): number | null {
  if (!attempt.currentSection || !attempt.sectionStartedAt) return null;
  const length = content.totalMinutes ? content.totalMinutes * 60_000 : sectionDurationMs(content, attempt.currentSection);
  return attempt.sectionStartedAt.getTime() + length;
}

/** The test has closed and this student's time for the whole of it is over (staff may try a test out at any time). */
export function isLate(attempt: Attempt, test: Pick<Test, "published" | "closesAt" | "content">, role: Role): boolean {
  return role === "student" && tooLateToContinue(test, attempt.startedAt, examMinutes(test.content) * 60_000);
}

export async function loadAttemptWithTest(attemptId: number): Promise<{ attempt: Attempt; test: Test } | null> {
  const [row] = await db
    .select({ attempt: attempts, test: tests })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(eq(attempts.id, attemptId))
    .limit(1);
  return row ?? null;
}

/** Auto-mark listening/reading and close the attempt. */
function finalScores(attempt: Attempt, content: TestContent) {
  const l = markListening(content, attempt.answers);
  const r = markReading(content, attempt.answers);
  const lRaw = l?.filter((q) => q.isCorrect).length ?? null;
  const rRaw = r?.filter((q) => q.isCorrect).length ?? null;
  const lBand = l && lRaw != null ? listeningBand(lRaw, l.length) : null;
  const rBand = r && rRaw != null ? readingBand(rRaw, r.length) : null;
  if (usesPoints(content)) {
    // General English: points per section instead of bands; Writing/Speaking points come from the teacher.
    const points = { ...attempt.feedback.points, ...autoPoints(content, attempt.answers) };
    const { total, max } = generalTotal(content, points);
    return {
      listeningRaw: lRaw,
      listeningTotal: l?.length ?? null,
      readingRaw: rRaw,
      readingTotal: r?.length ?? null,
      feedback: { ...attempt.feedback, points, max, total: total ?? undefined },
    };
  }
  return {
    listeningRaw: lRaw,
    listeningTotal: l?.length ?? null,
    listeningBand: lBand,
    readingRaw: rRaw,
    readingTotal: r?.length ?? null,
    readingBand: rBand,
    overallBand: overallFor(content, {
      listeningBand: lBand,
      readingBand: rBand,
      writingBand: attempt.writingBand,
      speakingBand: attempt.speakingBand,
    }),
  };
}

/** Opened, but no section was ever begun: there is nothing to submit. */
export function neverBegun(attempt: Attempt, content: TestContent): boolean {
  return attempt.status === "in_progress" && !attempt.sectionStartedAt && attempt.currentSection === availableSections(content)[0];
}

/** What else these students have taken in the same subject, oldest first: someone who stopped may have been given another version. */
export async function otherAttempts(of: (Pick<Attempt, "id" | "userId"> & { subject: string | null })[]) {
  if (of.length === 0) return [];
  const rows = await db
    .select({ id: attempts.id, userId: attempts.userId, status: attempts.status, startedAt: attempts.startedAt, submittedAt: attempts.submittedAt, testTitle: tests.title, subject: tests.subject })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(and(inArray(attempts.userId, of.map((a) => a.userId)), notInArray(attempts.id, of.map((a) => a.id)), isNull(tests.deletedAt)))
    .orderBy(asc(attempts.startedAt));
  return rows.filter((r) => of.some((a) => a.userId === r.userId && a.subject === r.subject));
}

/** The browser may report that the time is up a moment before the server's clock says so. */
const EARLY_MS = 2_000;

/**
 * Move to the next section, or submit the attempt if this was the last one. With one time for the whole exam the next
 * section takes over the clock that is running, and once it has run out the attempt is submitted at any section.
 */
export async function advanceSection(attempt: Attempt, content: TestContent): Promise<Attempt> {
  const order = availableSections(content);
  const idx = attempt.currentSection ? order.indexOf(attempt.currentSection) : -1;
  const deadline = content.totalMinutes ? sectionDeadline(attempt, content) : null;
  const over = deadline != null && Date.now() >= deadline - EARLY_MS;
  const next = over ? null : (order[idx + 1] ?? null);

  const patch: Partial<Attempt> = next
    ? { currentSection: next, sectionStartedAt: content.totalMinutes ? attempt.sectionStartedAt : null }
    : {
        currentSection: null,
        sectionStartedAt: null,
        // Without Writing/Speaking there is nothing for a teacher to mark: the result is final now.
        ...(needsTeacher(content)
          ? { status: "submitted" as const }
          : { status: "graded" as const, gradedAt: new Date() }),
        submittedAt: new Date(),
        ...finalScores(attempt, content),
      };

  // Guard on the current section so two concurrent requests cannot skip a section.
  const [updated] = await db
    .update(attempts)
    .set(patch)
    .where(
      and(
        eq(attempts.id, attempt.id),
        eq(attempts.status, "in_progress"),
        attempt.currentSection ? eq(attempts.currentSection, attempt.currentSection) : undefined,
      ),
    )
    .returning();
  return updated ?? (await loadAttemptWithTest(attempt.id))!.attempt;
}

/**
 * Open another section of an exam with one time for everything, forwards or back; the clock runs on.
 * (With a time for each section they are taken in order, see advanceSection.)
 */
export async function openSection(attempt: Attempt, content: TestContent, to: SectionKey): Promise<Attempt> {
  const deadline = sectionDeadline(attempt, content);
  if (!content.totalMinutes || !content[to] || attempt.status !== "in_progress" || deadline == null || Date.now() >= deadline) return attempt;
  const [updated] = await db
    .update(attempts)
    .set({ currentSection: to, lastSeenAt: new Date() })
    .where(and(eq(attempts.id, attempt.id), eq(attempts.status, "in_progress")))
    .returning();
  return updated ?? (await loadAttemptWithTest(attempt.id))!.attempt;
}

/**
 * Skip any sections whose time (plus grace) has fully run out, e.g. after the student closed the tab.
 * late (see isLate): sections not begun are skipped too, so the attempt is submitted with what it has.
 */
export async function syncExpiredSections(attempt: Attempt, content: TestContent, late = false): Promise<Attempt> {
  let current = attempt;
  for (let i = 0; i < SECTIONS.length; i++) {
    const deadline = sectionDeadline(current, content);
    const over = deadline == null ? late : Date.now() > deadline + SAVE_GRACE_MS;
    if (current.status !== "in_progress" || !over) break;
    current = await advanceSection(current, content);
  }
  return current;
}

/**
 * Close the sections whose time has run out for every attempt in progress, so a student who closed the
 * browser and never came back is not left "in progress" forever: when the last section has expired the
 * attempt is submitted (with the answers autosave kept) and reaches the grading list. A student waiting
 * on a section's instructions screen (its clock not started) can still go on, until the test has closed (see isLate).
 * Run when staff open Live, Submissions or the overview.
 */
export async function closeExpiredAttempts(): Promise<void> {
  const running = await db
    .select({ attempt: attempts, content: tests.content, published: tests.published, closesAt: tests.closesAt, role: users.role })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .innerJoin(users, eq(attempts.userId, users.id))
    .where(eq(attempts.status, "in_progress"));
  const now = Date.now();
  for (const { attempt, content, published, closesAt, role } of running) {
    if (neverBegun(attempt, content)) continue;
    const deadline = sectionDeadline(attempt, content);
    const late = isLate(attempt, { published, closesAt, content }, role);
    if (deadline == null ? late : now > deadline + SAVE_GRACE_MS) await syncExpiredSections(attempt, content, late);
  }
}

/** Merge one section's answers: the current one, or any while one clock runs for the whole exam. Returns false if it is closed. */
export async function mergeAnswers(
  attempt: Attempt,
  content: TestContent,
  section: SectionKey,
  incoming: Record<string, string>,
): Promise<{ ok: boolean; attempt: Attempt }> {
  const deadline = sectionDeadline(attempt, content);
  if (
    attempt.status !== "in_progress" ||
    !(attempt.currentSection === section || (content.totalMinutes && content[section])) ||
    deadline == null ||
    Date.now() > deadline + SAVE_GRACE_MS
  ) {
    return { ok: false, attempt };
  }
  // Speaking answers are recording file names written only by /api/recordings — never by the browser.
  if (section === "speaking") return { ok: true, attempt };
  const prefix = SECTION_PREFIX[section];
  // Grammar answers can be whole sentences ("Are there any armchairs in the living room?").
  const maxLen = section === "writing" ? 20_000 : section === "grammar" || section === "vocabulary" ? 400 : 200;
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (typeof v !== "string" || !new RegExp(`^${prefix}\\d{1,3}$`).test(k)) continue;
    clean[k] = v.slice(0, maxLen);
  }
  const merged = { ...attempt.answers, ...clean };
  const [updated] = await db
    .update(attempts)
    .set({ answers: merged, lastSeenAt: new Date() })
    .where(eq(attempts.id, attempt.id))
    .returning();
  return { ok: true, attempt: updated };
}
