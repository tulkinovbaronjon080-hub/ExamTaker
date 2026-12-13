/**
 * Grammar answers written as a whole sentence now count when the asked words are in them (answerInSentence).
 * Points are saved when a test is submitted, so this brings earlier submissions up to date. It only looks at
 * attempts that such a sentence changes, and only raises points. Runs on Vercel before every build; safe to run again.
 */
import { createClient } from "@libsql/client";
import { and, eq, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { databaseConfig } from "../src/db/connection";
import { attempts, tests } from "../src/db/schema";
import { autoPoints, generalTotal, markGroups, markSection, usesPoints } from "../src/lib/scoring";
import { groupsOf } from "../src/lib/test-schema";

async function main() {
  const client = createClient(databaseConfig());
  const db = drizzle(client);
  const rows = await db
    .select({ id: attempts.id, answers: attempts.answers, feedback: attempts.feedback, content: tests.content })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(ne(attempts.status, "in_progress"));
  let changed = 0;
  for (const { id, answers, feedback, content } of rows) {
    const groups = groupsOf(content, "grammar");
    const old = feedback.points?.grammar;
    if (!usesPoints(content) || !groups || old == null) continue;
    const right = (marked: { isCorrect: boolean }[]) => marked.filter((m) => m.isCorrect).length;
    if (right(markSection(content, "grammar", answers)!) === right(markGroups("G", groups, answers))) continue;
    const grammar = autoPoints(content, answers).grammar!;
    if (grammar <= old) continue;
    const { total } = generalTotal(content, { ...feedback.points, grammar });
    const updated = await db
      .update(attempts)
      .set({
        feedback:
          total == null
            ? sql`json_set(${attempts.feedback}, '$.points.grammar', ${grammar})`
            : sql`json_set(${attempts.feedback}, '$.points.grammar', ${grammar}, '$.total', ${total})`,
      })
      // Skip it if someone saved new marks meanwhile; the next run picks it up.
      .where(and(eq(attempts.id, id), sql`json_extract(${attempts.feedback}, '$.total') is ${feedback.total ?? null}`))
      .returning({ id: attempts.id });
    changed += updated.length;
  }
  client.close();
  console.log(`✓ grammar points brought up to date: ${changed}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
