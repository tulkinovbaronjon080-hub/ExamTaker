import "server-only";
import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { attemptPhotos, attempts, tests, users } from "@/db/schema";
import type { ResultFilters } from "./result-table";

/** Submissions matching the filters, newest first, with their test and student. */
export async function findResults(f: ResultFilters, limit?: number) {
  // Students only: staff trying a test out (a preview) never shows in results or exports.
  const where: SQL[] = [eq(users.role, "student")];
  if (f.status) where.push(eq(attempts.status, f.status));
  if (f.testId) where.push(eq(attempts.testId, f.testId));
  if (f.group) where.push(eq(users.groupName, f.group));
  if (f.from) where.push(gte(attempts.startedAt, f.from));
  if (f.to) where.push(lte(attempts.startedAt, f.to));

  const query = db
    .select({
      attempt: attempts,
      testId: tests.id,
      testTitle: tests.title,
      content: tests.content,
      studentName: users.name,
      studentLogin: users.login,
      studentGroup: users.groupName,
      photoAt: attemptPhotos.takenAt,
    })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .innerJoin(users, eq(attempts.userId, users.id))
    .leftJoin(attemptPhotos, eq(attemptPhotos.attemptId, attempts.id))
    .where(and(...where))
    .orderBy(desc(attempts.startedAt));
  return limit ? query.limit(limit) : query;
}
