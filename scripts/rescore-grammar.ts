/**
 * Points are saved when a test is submitted. This brings the Grammar points of earlier submissions up to date with
 * the test's answers and the marking rules of today (see answerInSentence). It only raises points.
 * Runs on Vercel before every build; safe to run again.
 */
import { createClient } from "@libsql/client";
import { eq, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { databaseConfig } from "../src/db/connection";
import { attempts, tests } from "../src/db/schema";
import { answerPieces, autoPoints, generalTotal, markSection, usesPoints } from "../src/lib/scoring";
import { groupsOf } from "../src/lib/test-schema";

/**
 * Once, at the teacher's request (13 December 2026): an early version of the sentence rule and a key read as "or"
 * had raised some Grammar points too far. Those submissions are brought down to today's marking. No effect later.
 */
const RULE_FIXED_AT = Date.parse("2026-12-13T13:10:00Z");
const CORRECT_UNTIL = Date.parse("2026-12-14T19:00:00Z");

async function main() {
  // Preview builds share the live database: only the production build may change it.
  if (process.env.VERCEL_ENV === "preview") return console.log("• preview build: database left alone");
  const client = createClient(databaseConfig());
  const db = drizzle(client);
  const rows = await db
    .select({ id: attempts.id, answers: attempts.answers, feedback: attempts.feedback, submittedAt: attempts.submittedAt, content: tests.content, title: tests.title })
    .from(attempts)
    .innerJoin(tests, eq(attempts.testId, tests.id))
    .where(ne(attempts.status, "in_progress"));
  let changed = 0;
  const report = new Map<string, number>();
  const count = (line: string) => report.set(line, (report.get(line) ?? 0) + 1);
  for (const { id, answers, feedback, submittedAt, content, title } of rows) {
    const groups = groupsOf(content, "grammar");
    const old = feedback.points?.grammar;
    if (!usesPoints(content) || !groups || old == null) continue;
    count(`${title}: submissions`);
    // Sentences still marked wrong, by question, to show gaps in the rule or the key. Never a name; an answer is
    // printed only when several students wrote the same one (see the end).
    const marked = new Map(markSection(content, "grammar", answers)!.map((m) => [m.n, m]));
    for (const q of groups.flatMap((g) => (g.type === "gap" ? g.questions : []))) {
      const m = marked.get(q.n)!;
      const said = m.given.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.?!]+$/, "");
      if (m.isCorrect || said.split(" ").length < 2) continue;
      const line = `${title}: marked wrong, ${q.n}. "${q.prompt}" = "${m.correct}"`;
      count(line);
      count(`${line} <- ${said}`);
    }
    const grammar = autoPoints(content, answers).grammar!;
    if (grammar < old) {
      // Never lowered here: that is the teacher's decision. Counted, so they can make it.
      count(`${title}: Grammar points above today's marking by ${Math.round((old - grammar) * 10) / 10} (left as they are)`);
      for (const q of groups.flatMap((g) => (g.type === "gap" ? g.questions : []))) {
        const m = marked.get(q.n)!;
        if (!m.isCorrect && m.given.trim() && answerPieces([q.answer].flat(), q.prompt)) count(`${title}: above today's marking, only a part of ${q.n} written`);
      }
    }
    const lower = grammar < old && Date.now() < CORRECT_UNTIL && submittedAt != null && submittedAt.getTime() < RULE_FIXED_AT;
    if (grammar <= old && !lower) continue;
    const { max } = generalTotal(content, {});
    // The sections' points were changed after this submission: its other points are on the old scale.
    if (feedback.max != null && feedback.max !== max) {
      count(`${title}: left alone, the test's points have changed`);
      continue;
    }
    count(`${title}: Grammar points to ${lower ? "lower" : "raise"}`);
    if (lower) console.log(`  corrected: attempt ${id}, Grammar ${old} -> ${grammar}`);
    // Worked out in the database, so marks saved at this moment are not lost.
    const total = feedback.total == null ? sql`` : sql`, '$.total', round(json_extract(${attempts.feedback}, '$.total') + ${grammar - old}, 1)`;
    const updated = await db
      .update(attempts)
      .set({ feedback: sql`json_set(${attempts.feedback}, '$.points.grammar', ${grammar}${total})` })
      .where(eq(attempts.id, id))
      .returning({ id: attempts.id });
    changed += updated.length;
  }
  client.close();
  for (const [line, n] of [...report].sort()) if (n >= 3 || !line.includes(" <- ")) console.log(`  ${n} × ${line}`);
  console.log(`✓ grammar points brought up to date: ${changed}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
