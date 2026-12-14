import "server-only";
import { and, desc, eq, gte, inArray, isNull, lte, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { attemptPhotos, attempts, tests, users } from "@/db/schema";
import type { CurrentUser } from "./auth";
import type { ResultFilters } from "./result-table";
import { subjectScope } from "./subjects";

/** Submissions matching the filters that this member of staff may see, newest first, with their test and student. */
export async function findResults(f: ResultFilters, me: CurrentUser) {
  // Students only: staff trying a test out (a preview) never shows in results or exports.
  const where: SQL[] = [eq(users.role, "student"), isNull(tests.deletedAt)];
  const scope = subjectScope(me);
  if (scope) where.push(scope);
  if (f.subject) where.push(eq(tests.subject, f.subject));
  if (f.status) where.push(eq(attempts.status, f.status));
  if (f.testId) where.push(eq(attempts.testId, f.testId));
  if (f.group) where.push(eq(users.groupName, f.group));
  if (f.from) where.push(gte(attempts.startedAt, f.from));
  if (f.to) where.push(lte(attempts.startedAt, f.to));

  const rows = await db
    .select({
      attempt: attempts,
      testId: tests.id,
      testTitle: tests.title,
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
    .orderBy(desc(attempts.startedAt), desc(attempts.id));

  // Each test's questions once, not again with every submission.
  const ids = [...new Set(rows.map((r) => r.testId))];
  const contents = new Map(
    ids.length ? (await db.select({ id: tests.id, content: tests.content }).from(tests).where(inArray(tests.id, ids))).map((x) => [x.id, x.content]) : [],
  );
  return rows.flatMap((r) => {
    const content = contents.get(r.testId);
    return content ? [{ ...r, content }] : [];
  });
}
