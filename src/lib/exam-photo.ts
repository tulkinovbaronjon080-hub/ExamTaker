import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { type Attempt, attemptPhotos, type Role, type Test } from "@/db/schema";
import { availableSections } from "./attempts";

/**
 * This student still has to take the photo: the test asks for one and the first section has not started.
 * Never in the middle of an exam (a teacher may switch the rule on while students are writing).
 */
export async function photoMissing(attempt: Attempt, test: Test, role: Role): Promise<boolean> {
  if (!test.requirePhoto || role !== "student" || attempt.status !== "in_progress") return false;
  if (attempt.sectionStartedAt || attempt.currentSection !== availableSections(test.content)[0]) return false;
  const [photo] = await db.select({ at: attemptPhotos.takenAt }).from(attemptPhotos).where(eq(attemptPhotos.attemptId, attempt.id));
  return !photo;
}
