import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { attemptPhotos } from "@/db/schema";
import { deleteFiles, listFiles } from "./storage";

/** Students' speaking recordings. Private: served only to the student and to staff (see ./storage.ts). */

/** A 10-minute Opus recording is about 5 MB; this leaves room for other codecs. */
export const MAX_RECORDING_BYTES = 25 * 1024 * 1024;

export const RECORDING_TYPES: Record<string, string> = {
  webm: "audio/webm",
  ogg: "audio/ogg",
  mp4: "audio/mp4",
};

/** "a12-q3-0123456789ab.webm" = attempt 12, speaking question 3. Anything else is rejected. */
export const RECORDING_NAME = /^a(\d+)-q(\d{1,3})-[a-f0-9]{12}\.(webm|ogg|mp4)$/;

/** File extension for what the browser's MediaRecorder produced (Chrome: webm, Firefox: ogg, Safari: mp4). */
export function extensionFor(mime: string): string | null {
  const base = mime.split(";")[0].trim().toLowerCase();
  if (base === "audio/webm" || base === "video/webm") return "webm";
  if (base === "audio/ogg") return "ogg";
  if (base === "audio/mp4" || base === "video/mp4" || base === "audio/x-m4a") return "mp4";
  return null;
}

/** Delete every recording and photo that belongs to the given attempts (after they are deleted). */
export async function removeRecordings(attemptIds: number[]): Promise<void> {
  if (attemptIds.length === 0) return;
  await db.delete(attemptPhotos).where(inArray(attemptPhotos.attemptId, attemptIds));
  for (const id of new Set(attemptIds)) {
    // "a12-" matches attempt 12 only (never a120-…); the name check keeps anything unexpected.
    const files = (await listFiles("recordings", `a${id}-`)).filter((f) => Number(RECORDING_NAME.exec(f)?.[1]) === id);
    await deleteFiles("recordings", files);
  }
}
