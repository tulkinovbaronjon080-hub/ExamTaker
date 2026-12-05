import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { attempts } from "@/db/schema";
import { loadAttemptWithTest, SAVE_GRACE_MS, sectionDeadline } from "@/lib/attempts";
import { getCurrentUser } from "@/lib/auth";
import { extensionFor, MAX_RECORDING_BYTES, RECORDING_NAME, RECORDING_TYPES } from "@/lib/recordings";
import { deleteFiles, saveFile } from "@/lib/storage";
import { speakingNumbers } from "@/lib/test-schema";

/**
 * A student uploads the recording of one speaking answer.
 * Body (multipart): attemptId, n (question number), file (audio blob).
 * Only accepted while the student's Speaking section is open.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const attemptId = Number(form?.get("attemptId"));
  const n = Number(form?.get("n"));
  const file = form?.get("file");
  if (!(file instanceof File) || !Number.isInteger(attemptId) || !Number.isInteger(n)) {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }
  if (file.size === 0) return Response.json({ error: "The recording is empty." }, { status: 400 });
  if (file.size > MAX_RECORDING_BYTES) return Response.json({ error: "The recording is too large." }, { status: 413 });
  const ext = extensionFor(file.type);
  if (!ext) return Response.json({ error: "Unsupported audio format." }, { status: 415 });

  const row = await loadAttemptWithTest(attemptId);
  if (!row || row.attempt.userId !== user.id) return Response.json({ error: "Not found." }, { status: 404 });
  const { attempt, test } = row;

  const deadline = sectionDeadline(attempt, test.content);
  if (
    attempt.status !== "in_progress" ||
    attempt.currentSection !== "speaking" ||
    deadline == null ||
    Date.now() > deadline + SAVE_GRACE_MS
  ) {
    return Response.json({ error: "The Speaking section is closed." }, { status: 409 });
  }
  if (!speakingNumbers(test.content).includes(n)) {
    return Response.json({ error: "Unknown question." }, { status: 400 });
  }

  const name = `a${attemptId}-q${n}-${randomBytes(6).toString("hex")}.${ext}`;
  await saveFile("recordings", name, Buffer.from(await file.arrayBuffer()), RECORDING_TYPES[ext]);

  // Atomic update of one key, so two uploads at once cannot overwrite each other.
  const key = `S${n}`;
  const [updated] = await db
    .update(attempts)
    .set({ answers: sql`json_set(${attempts.answers}, ${`$.${key}`}, ${name})` })
    .where(and(eq(attempts.id, attemptId), eq(attempts.status, "in_progress"), eq(attempts.currentSection, "speaking")))
    .returning({ id: attempts.id });
  if (!updated) {
    await deleteFiles("recordings", [name]);
    return Response.json({ error: "The Speaking section is closed." }, { status: 409 });
  }

  // Replace an earlier take of the same question.
  const previous = attempt.answers[key];
  if (previous && previous !== name && RECORDING_NAME.test(previous)) {
    await deleteFiles("recordings", [previous]);
  }

  return Response.json({ file: name });
}
