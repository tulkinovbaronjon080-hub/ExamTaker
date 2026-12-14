import { and, asc, count, desc, eq, gt, lt, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ResultCell } from "@/components/results";
import { Icon } from "@/components/icons";
import { cx, EmptyState, PageHeader, StatusBadge, ui } from "@/components/ui";
import { fmt } from "@/i18n";
import { db } from "@/db";
import { attempts, tests, users } from "@/db/schema";
import { dateFormatter, getLocale, getMessages } from "@/i18n/server";
import { sweepAiGrading } from "@/lib/ai-grading";
import { closeExpiredAttempts } from "@/lib/attempts";
import { requireUser } from "@/lib/auth";
import { subjectScope } from "@/lib/subjects";

export const metadata: Metadata = { title: "Overview" };

/** Time for the AI marking that runs after the response is sent (see lib/ai-grading.ts). */
export const maxDuration = 120;

/** Now, and two days from now: tests closing in between are listed. */
function nextTwoDays(): [Date, Date] {
  const now = Date.now();
  return [new Date(now), new Date(now + 48 * 3_600_000)];
}

export default async function AdminOverview() {
  const [me, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = m.overview;
  const mine = subjectScope(me);
  // So "waiting for grading" includes students whose time ran out after they left.
  await closeExpiredAttempts();
  await sweepAiGrading(await getLocale());

  const [now, soon] = nextTwoDays();
  const [[students], [testCount], [awaiting], [live], closing, recent] = await Promise.all([
    db.select({ n: count() }).from(users).where(eq(users.role, "student")),
    db.select({ n: count() }).from(tests).where(and(isNull(tests.deletedAt), mine)),
    // Students' attempts only (staff previews are not work for anyone).
    db
      .select({ n: count() })
      .from(attempts)
      .innerJoin(users, eq(attempts.userId, users.id))
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .where(and(eq(attempts.status, "submitted"), eq(users.role, "student"), isNull(tests.deletedAt), mine)),
    db
      .select({ n: count() })
      .from(attempts)
      .innerJoin(users, eq(attempts.userId, users.id))
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .where(and(eq(attempts.status, "in_progress"), eq(users.role, "student"), isNull(tests.deletedAt), mine)),
    // Published tests that close in the next two days.
    db
      .select({ id: tests.id, title: tests.title, closesAt: tests.closesAt })
      .from(tests)
      .where(and(eq(tests.published, true), gt(tests.closesAt, now), lt(tests.closesAt, soon), mine))
      .orderBy(asc(tests.closesAt))
      .limit(3),
    db
      .select({ attempt: attempts, testTitle: tests.title, content: tests.content, studentName: users.name })
      .from(attempts)
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .innerJoin(users, eq(attempts.userId, users.id))
      .where(and(eq(users.role, "student"), isNull(tests.deletedAt), mine))
      .orderBy(desc(attempts.startedAt))
      .limit(8),
  ]);

  // What a teacher opens this page for: work waiting for them, students in a test, tests about to close.
  const tasks = [
    awaiting.n > 0 && { key: "grade", text: fmt(t.gradeQueue, { n: awaiting.n }), href: "/admin/attempts?status=submitted", urgent: true },
    live.n > 0 && { key: "live", text: fmt(t.liveNow, { n: live.n }), href: "/admin/live", urgent: false },
    ...closing.map((c) => ({
      key: `close-${c.id}`,
      text: fmt(t.closingSoon, { test: c.title, time: formatDate(c.closesAt) }),
      href: `/admin/tests/${c.id}`,
      urgent: false,
    })),
  ].filter((x) => x !== false);

  return (
    <>
      <PageHeader title={t.title} description={fmt(t.totals, { s: students.n, t: testCount.n })} />
      <section aria-labelledby="needs-you">
        <h2 id="needs-you" className="mb-3 text-lg font-semibold text-slate-900">
          {t.needsYou}
        </h2>
        {tasks.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 px-5 py-6 text-sm text-slate-600">{t.allClear}</p>
        ) : (
          <ul className={cx(ui.card, "divide-y divide-slate-100")}>
            {tasks.map((x) => (
              <li key={x.key}>
                <Link
                  href={x.href}
                  className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600"
                >
                  <span aria-hidden className={cx("size-2 shrink-0 rounded-full", x.urgent ? "bg-amber-500" : "bg-indigo-500")} />
                  <span className={cx("flex-1", x.urgent ? "font-semibold text-slate-900" : "text-slate-800")}>{x.text}</span>
                  <Icon name="arrowRight" className="size-4 text-slate-500" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <h2 className="mt-12 mb-4 text-lg font-semibold text-slate-900">{t.recent}</h2>
      {recent.length === 0 ? (
        <EmptyState title={t.emptyTitle} description={t.emptyDesc} />
      ) : (
        <div className={cx(ui.card, "overflow-x-auto")}>
          <table className="w-full">
            <thead className="border-b border-slate-100 bg-slate-50/70">
              <tr>
                <th className={ui.th}>{m.common.student}</th>
                <th className={ui.th}>{m.common.test}</th>
                <th className={cx(ui.th, "hidden sm:table-cell")}>{m.common.started}</th>
                <th className={cx(ui.th, "hidden text-center sm:table-cell")}>{m.common.overall}</th>
                <th className={ui.th}>{m.common.status}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recent.map(({ attempt: a, testTitle, content, studentName }) => (
                <tr key={a.id} className="hover:bg-slate-50/60">
                  <td className={cx(ui.td, "font-medium text-slate-900")}>
                    <Link href={`/admin/attempts/${a.id}`} className="hover:text-indigo-600">
                      {studentName}
                    </Link>
                  </td>
                  <td className={ui.td}>{testTitle}</td>
                  <td className={cx(ui.td, "hidden text-slate-600 sm:table-cell")}>{formatDate(a.startedAt)}</td>
                  <td className={cx(ui.td, "hidden text-center sm:table-cell")}>
                    <ResultCell attempt={a} content={content} />
                  </td>
                  <td className={ui.td}>
                    <StatusBadge status={a.status} labels={m.common.statuses} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
