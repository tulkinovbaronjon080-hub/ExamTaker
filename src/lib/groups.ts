import "server-only";
import { asc, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

/** Every student group in use, A → Z (for choosing who sees a test and filtering results). */
export async function studentGroups(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ group: users.groupName })
    .from(users)
    .where(isNotNull(users.groupName))
    .orderBy(asc(users.groupName));
  return rows.map((r) => r.group).filter((g): g is string => Boolean(g));
}
