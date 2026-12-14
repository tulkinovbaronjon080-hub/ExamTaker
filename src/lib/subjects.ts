import "server-only";
import { inArray, isNotNull, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { tests } from "@/db/schema";
import type { CurrentUser } from "./auth";
import { DEFAULT_SUBJECTS, ownSubjects } from "./subject-rules";

/** For queries that join `tests`: only the subjects this teacher works with (undefined = no limit). */
export function subjectScope(user: CurrentUser): SQL | undefined {
  const own = ownSubjects(user);
  return own ? inArray(tests.subject, own) : undefined;
}

/** Every subject in use and the usual ones, A → Z. */
export async function allSubjects(): Promise<string[]> {
  const rows = await db.selectDistinct({ subject: tests.subject }).from(tests).where(isNotNull(tests.subject));
  return [...new Set([...rows.map((r) => r.subject!), ...DEFAULT_SUBJECTS])].sort((a, b) => a.localeCompare(b));
}
