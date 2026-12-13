/**
 * Points are saved when a test is submitted. This brings the Grammar points of earlier submissions up to date with
 * the test's answers and the marking rules of today (see answerInSentence). It only raises points.
 * Runs on Vercel before every build; safe to run again.
 */
import { createClient } from "@libsql/client";
import { and, eq, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { databaseConfig } from "../src/db/connection";
import { attempts, tests } from "../src/db/schema";
import { autoPoints, generalTotal, markSection, usesPoints } from "../src/lib/scoring";
import { groupsOf } from "../src/lib/test-schema";

async function main() {
  const client = createClient(databaseConfig());
  const db = drizzle(client);
  const rows = await db
    .select({ id: attempts.id, answers: attempts.answers, feedback: attempts.feedback, content: tests.content, title: tests.title })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(ne(attempts.status, "in_progress"));
  let changed = 0;
  const report = new Map<string, number>();
  const count = (line: string) => report.set(line, (report.get(line) ?? 0) + 1);
  for (const { id, answers, feedback, content, title } of rows) {
    const groups = groupsOf(content, "grammar");
    const old = feedback.points?.grammar;
    if (!usesPoints(content) || !groups || old == null) continue;
    count(`${title}: submissions`);
    // Sentences still marked wrong, by question (never the student's name or text): shows gaps in the rule or the key.
    const marked = new Map(markSection(content, "grammar", answers)!.map((m) => [m.n, m]));
    for (const q of groups.flatMap((g) => (g.type === "gap" ? g.questions : []))) {
      const m = marked.get(q.n)!;
      if (!m.isCorrect && m.given.trim().split(/\s+/).length > 2) count(`${title}: sentence marked wrong, ${q.n}. "${q.prompt}" = "${m.correct}"`);
    }
    const grammar = autoPoints(content, answers).grammar!;
    if (grammar <= old) continue;
    const { total, max } = generalTotal(content, { ...feedback.points, grammar });
    // The sections' points were changed after this submission: its other points are on the old scale.
    if (feedback.max != null && feedback.max !== max) {
      count(`${title}: left alone, the test's points have changed`);
      continue;
    }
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
    if (updated.length) count(`${title}: Grammar points raised`);
  }
  client.close();
  for (const [line, n] of [...report].sort()) console.log(`  ${n} × ${line}`);
  console.log(`✓ grammar points brought up to date: ${changed}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
