import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { db } from "@/db";
import { type AiMarking, type Attempt, attempts, tests } from "@/db/schema";
import { type Locale, MESSAGES } from "@/i18n";
import {
  AI_MAX_TRIES,
  AI_RULES,
  aiGradingDue,
  aiJob,
  applyRules,
  canAskAi,
  capByLength,
  feedbackText,
  gradeSchema,
  lengthNote,
  parseGrade,
  systemPrompt,
  userPrompt,
  writingIsEmpty,
} from "./ai-grading-core";
import { loadAttemptWithTest } from "./attempts";
import { extensionOf, MEDIA_TYPES, SAFE_NAME } from "./media";
import { generalTotal, markedRubric, writingRubric } from "./scoring";
import { readBlobFile, usesBlob } from "./storage";
import type { TestContent } from "./test-schema";

const apiKey = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
/** Tried in order: the next one steps in when a model is busy, over its limit or too slow. */
const models = () =>
  (process.env.GEMINI_MODEL || "gemini-3.6-flash,gemini-3.5-flash-lite").split(",").map((m) => m.trim()).filter(Boolean);
const statusOf = (e: unknown) => (e as { status?: unknown } | null)?.status;

/** Without a key everything works as before: writing waits for the teacher. */
export const aiConfigured = () => Boolean(apiKey());

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** How long a student's result page keeps saying "AI is checking" before it points to the teacher instead. */
const WAIT_MS = 30 * 60_000;
/** Submissions picked up per visit of a staff page, so one visit cannot use up the day's free requests. */
const SWEEP = 5;

/** The result page shows "AI is checking your writing" (and refreshes itself). */
export function aiGradingPending(attempt: Attempt, content: TestContent): boolean {
  return (
    aiConfigured() &&
    attempt.status === "submitted" &&
    aiJob(attempt, content) != null &&
    attempt.submittedAt != null &&
    Date.now() - attempt.submittedAt.getTime() < WAIT_MS
  );
}

/** Mark this attempt's writing once the response has been sent, if it is due. Safe to call on every visit. */
export function scheduleAiGrading(attempt: Attempt, content: TestContent, locale: Locale): void {
  if (!aiConfigured() || !aiGradingDue(attempt, content, Date.now())) return;
  after(() => gradeWriting(attempt.id, locale));
}

/** When staff open a page: pick up submissions whose student closed the browser before the marking ran. */
export async function sweepAiGrading(locale: Locale): Promise<void> {
  await updateOldMarks();
  if (!aiConfigured()) return;
  const rows = await db
    .select({ attempt: attempts, content: tests.content })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(
      or(
        and(
          eq(attempts.status, "submitted"),
          or(sql`json_extract(${tests.content}, '$.writing.aiGrading') = 1`, sql`json_extract(${attempts.feedback}, '$.ai.asked') = 1`),
        ),
        and(eq(attempts.status, "graded"), sql`json_extract(${attempts.feedback}, '$.aiAgain') is not null`),
      ),
    )
    .orderBy(asc(attempts.submittedAt));
  const now = Date.now();
  const ids = rows.filter((r) => aiGradingDue(r.attempt, r.content, now)).slice(0, SWEEP).map((r) => r.attempt.id);
  if (ids.length) after(() => Promise.all(ids.map((id) => gradeWriting(id, locale))));
}

/** A teacher asked for a check (or another one) of these writings: queue them and start on the first few. */
export async function queueAiCheck(ids: number[], locale: Locale): Promise<void> {
  if (!aiConfigured() || ids.length === 0) return;
  const rows = await db
    .select({ attempt: attempts, content: tests.content })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(inArray(attempts.id, ids));
  for (const { attempt, content } of rows) {
    if (!canAskAi(attempt, content)) continue;
    const key = attempt.status === "graded" ? "aiAgain" : "ai";
    const seen = attempt.feedback[key];
    await writeAi(attempt.id, { key, at: seen?.at ?? null }, { status: "retry", at: Date.now(), tries: 0, asked: true });
  }
  await sweepAiGrading(locale);
}

/** AI marks given under older rules get the current ones. A teacher's marks carry no "ai" and are never touched. */
async function updateOldMarks(): Promise<void> {
  const rows = await db
    .select({ attempt: attempts, content: tests.content })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(
      and(
        eq(attempts.status, "graded"),
        sql`json_extract(${attempts.feedback}, '$.ai.status') = 'done'`,
        sql`coalesce(json_extract(${attempts.feedback}, '$.ai.rules'), 1) < ${AI_RULES}`,
      ),
    );
  for (const { attempt: a, content: current } of rows) {
    const fb = a.feedback;
    if (!fb.ai || !fb.writingRubric || !current.writing || fb.writingRubric.length !== markedRubric(current, fb).length) continue;
    const content = { ...current, writing: { ...current.writing, rubric: markedRubric(current, fb) } };
    // The note goes in the language the feedback was written in.
    const language = Object.values(MESSAGES).find((m) => fb.writingComment?.includes(m.results.aiScores)) ?? MESSAGES.en;
    const { scores, comment } = applyRules(fb.writingRubric, fb.writingComment, content, a.answers, language.results.aiTooShort);
    const points = { ...fb.points, writing: scores.reduce((s, x) => s + x, 0) };
    const { total, max } = generalTotal(content, points);
    await db
      .update(attempts)
      .set({
        feedback: { ...fb, points, writingRubric: scores, writingComment: comment, total: total ?? undefined, max, ai: { ...fb.ai, rules: AI_RULES } },
      })
      .where(and(eq(attempts.id, a.id), eq(attempts.status, "graded"), sql`json_extract(${attempts.feedback}, '$.ai.at') = ${fb.ai.at}`));
  }
}

async function gradeWriting(attemptId: number, locale: Locale): Promise<void> {
  const row = await loadAttemptWithTest(attemptId);
  if (!row || !aiGradingDue(row.attempt, row.test.content, Date.now())) return;
  const content = row.test.content;
  const { key, seen } = aiJob(row.attempt, content)!;
  const tries = (seen?.tries ?? 0) + 1;
  const asked = seen?.asked;

  // Claim it: of several visits at the same moment only one may call the AI.
  const at = Date.now();
  const claimed = await writeAi(attemptId, { key, at: seen?.at ?? null }, { status: "running", at, tries, asked });
  if (!claimed) return;

  try {
    // Nothing written needs no AI: 0 on every criterion.
    const empty = writingIsEmpty(content, claimed.answers);
    const grade = empty ? null : parseGrade(await askGemini(content, claimed.answers, locale), content);
    if (grade) grade.scores = capByLength(grade.scores, content, claimed.answers);
    const scores = grade?.scores ?? writingRubric(content).map(() => 0);
    const t = MESSAGES[locale].results;
    const comment = grade && [lengthNote(content, claimed.answers, t.aiTooShort), feedbackText(grade, content, t)].filter(Boolean).join("\n\n");
    const points = { ...claimed.feedback.points, writing: scores.reduce((s, x) => s + x, 0) };
    const { total, max } = generalTotal(content, points);
    await db
      .update(attempts)
      .set({
        status: "graded",
        gradedBy: null,
        gradedAt: new Date(),
        feedback: {
          ...claimed.feedback,
          points,
          writingRubric: scores,
          writingCriteria: writingRubric(content),
          total: total ?? undefined,
          max,
          writingComment: comment || undefined,
          ai: { status: "done", at: Date.now(), tries, rules: AI_RULES },
          aiAgain: undefined,
        },
      })
      .where(mine(attemptId, { key, at }));
  } catch (e) {
    const status = statusOf(e);
    // Never log the student's text: the status and the reason are enough.
    console.error(`AI grading of attempt ${attemptId} failed (try ${tries}, HTTP ${status ?? "-"}): ${(e as Error).message?.slice(0, 300)}`);
    // Over the limit (a whole class finishing at once) or Google is overloaded: wait; it does not count as a try.
    // When the day's free requests are used up, asking every minute is pointless.
    const pause = status === 429 && /per day/i.test((e as Error).message ?? "") ? 30 * 60_000 : 60_000;
    const next: AiMarking | null =
      status === 429 || status === 503
        ? { status: "retry", at: Date.now() + pause + Math.round(Math.random() * 60_000), tries: tries - 1, asked }
        : tries < AI_MAX_TRIES
          ? { status: "retry", at: Date.now() + 30_000, tries, asked }
          : // A repeated check that cannot be done simply ends: the marks from the first one stay.
            key === "aiAgain"
            ? null
            : { status: "failed", at: Date.now(), tries };
    await writeAi(attemptId, { key, at }, next);
  }
}

type Slot = { key: "ai" | "aiAgain"; at: number | null };
const path$ = (key: Slot["key"]) => sql.raw(key === "ai" ? "'$.ai'" : "'$.aiAgain'");

/**
 * Still in the state we last saw. Saving a teacher's marks removes "ai" and "aiAgain", so a run that
 * finishes later finds nothing to write to and never overwrites them.
 */
const mine = (attemptId: number, { key, at }: Slot) =>
  and(
    eq(attempts.id, attemptId),
    key === "ai"
      ? eq(attempts.status, "submitted")
      : and(eq(attempts.status, "graded"), sql`json_extract(${attempts.feedback}, '$.ai.status') = 'done'`),
    at == null
      ? sql`json_extract(${attempts.feedback}, ${path$(key)}) is null`
      : sql`json_extract(json_extract(${attempts.feedback}, ${path$(key)}), '$.at') = ${at}`,
  );

async function writeAi(attemptId: number, slot: Slot, ai: AiMarking | null): Promise<Attempt | undefined> {
  const [updated] = await db
    .update(attempts)
    .set({
      feedback: ai
        ? sql`json_set(${attempts.feedback}, ${path$(slot.key)}, json(${JSON.stringify(ai)}))`
        : sql`json_remove(${attempts.feedback}, ${path$(slot.key)})`,
    })
    .where(mine(attemptId, slot))
    .returning();
  return updated;
}

async function askGemini(content: TestContent, answers: Record<string, string>, locale: Locale): Promise<string> {
  const images = await Promise.all(
    (content.writing?.tasks ?? []).flatMap((t) => (t.imageUrl ? [taskImage(t.imageUrl)] : [])),
  );
  const client = new GoogleGenAI({ apiKey: apiKey() });
  const ask = async (model: string) => {
    const reply = await client.interactions.create(
      {
        model,
        // Do not keep the conversation on Google's side for later retrieval.
        store: false,
        system_instruction: systemPrompt(locale, content),
        input: [...images, { type: "text", text: userPrompt(content, answers) }],
        response_format: { type: "text", mime_type: "application/json", schema: gradeSchema(content) },
        // The limit includes the model's thinking.
        generation_config: { thinking_level: "medium", max_output_tokens: 16_000 },
      },
      { timeout: 45_000, maxRetries: 0 },
    );
    if (reply.status !== "completed" || !reply.output_text) throw new Error(`Gemini reply: ${reply.status}`);
    return reply.output_text;
  };

  let failure: unknown = new Error("No Gemini model is set");
  for (const model of models()) {
    try {
      return await ask(model);
    } catch (e) {
      failure = e;
      const status = statusOf(e);
      // A wrong key or a bad request fails the same way on every model.
      if (status === 400 || status === 401 || status === 403) break;
    }
  }
  throw failure;
}

/** A picture the task is about. If it cannot be read the AI would be marking blind, so this throws. */
async function taskImage(url: string) {
  const name = url.startsWith("/api/media/") ? url.slice("/api/media/".length) : "";
  const mime = MEDIA_TYPES[extensionOf(name)];
  if (!SAFE_NAME.test(name) || !mime?.startsWith("image/") || mime === "image/svg+xml") {
    throw new Error("The task's picture cannot be sent to the AI");
  }
  const file = usesBlob()
    ? await readBlobFile("uploads", name, MAX_IMAGE_BYTES)
    : await readFile(path.join(process.cwd(), "data", "uploads", name));
  if (!file || file.length > MAX_IMAGE_BYTES) throw new Error("The task's picture is missing or too large");
  return { type: "image" as const, mime_type: mime, data: file.toString("base64") };
}
