import { sectionNames } from "@/i18n/sections";
import { and, desc, eq, ne, type SQL, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import { cx, EmptyState, PageHeader, ui } from "@/components/ui";
import { db } from "@/db";
import { attempts, tests, users } from "@/db/schema";
import { fmt } from "@/i18n";
import { getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { studentGroups } from "@/lib/groups";
import { formatPoints } from "@/lib/scoring";
import { testStats } from "@/lib/stats";
import { subjectScope } from "@/lib/subjects";
import { TestOptions } from "@/components/TestFilter";

export const metadata: Metadata = { title: "Statistics" };

/** Questions fewer students than this got right are highlighted: worth going over in class. */
const HARD = 0.4;

const pct = (rate: number) => `${Math.round(rate * 100)}%`;

/**
 * Statistics for one test: average, lowest and highest score per section, and how many students
 * answered each question correctly (hardest first), optionally for one group.
 */
export default async function StatsPage({ searchParams }: PageProps<"/admin/stats">) {
  const [me, m] = await Promise.all([requireUser(["admin", "teacher"]), getMessages()]);
  const t = m.stats;
  const sp = await searchParams;
  const group = typeof sp.group === "string" && sp.group ? sp.group : null;

  const [testList, groups] = await Promise.all([
    db.select({ id: tests.id, title: tests.title, subject: tests.subject, content: tests.content }).from(tests).where(and(isNull(tests.deletedAt), subjectScope(me))).orderBy(desc(tests.createdAt)),
    studentGroups(),
  ]);
  const test = testList.find((x) => x.id === Number(sp.test)) ?? testList[0];

  const where: SQL[] = test ? [eq(attempts.testId, test.id), ne(attempts.status, "in_progress"), eq(users.role, "student")] : [];
  if (group) where.push(eq(users.groupName, group));
  const rows = test
    ? await db
        .select({ attempt: attempts })
        .from(attempts)
        .innerJoin(users, eq(attempts.userId, users.id))
        .where(and(...where))
    : [];
  const names = sectionNames(m.common, test?.content.format);
  const stats = test ? testStats(test.content, rows.map((r) => r.attempt)) : null;
  const hardest = stats ? [...stats.questions].filter((q) => q.rate < HARD).sort((a, b) => a.rate - b.rate).slice(0, 10) : [];
  const show = (v: number | null, outOf: number | null) => (v == null ? "—" : outOf == null ? v.toFixed(1) : formatPoints(v));

  return (
    <>
      <PageHeader title={t.title} description={t.description} />

      <form method="get" className={cx(ui.card, "mb-6 flex flex-wrap items-end gap-3 p-4")}>
        <div className="min-w-56 flex-1">
          <label htmlFor="s-test" className={ui.label}>
            {m.common.test}
          </label>
          <select id="s-test" name="test" defaultValue={test?.id ?? ""} className={ui.input}>
            <TestOptions list={testList} />
          </select>
        </div>
        {groups.length > 0 && (
          <div className="min-w-36">
            <label htmlFor="s-group" className={ui.label}>
              {m.submissions.group}
            </label>
            <select id="s-group" name="group" defaultValue={group ?? ""} className={ui.input}>
              <option value="">{m.submissions.allGroups}</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        )}
        <button type="submit" className={cx(ui.btn, ui.btnPrimary)}>
          {m.submissions.show}
        </button>
      </form>

      {!stats || stats.attempts === 0 ? (
        <EmptyState title={t.emptyTitle} description={t.emptyDesc} />
      ) : (
        <div className="space-y-8">
          <section>
            <h2 className="mb-3 text-lg font-semibold text-slate-900">{fmt(t.scores, { n: stats.attempts })}</h2>
            <div className={cx(ui.card, "overflow-x-auto")}>
              <table className="w-full">
                <thead className="border-b border-slate-100 bg-slate-50/70">
                  <tr>
                    <th className={ui.th}>{t.part}</th>
                    <th className={cx(ui.th, "text-right")}>{t.average}</th>
                    <th className={cx(ui.th, "text-right")}>{t.lowest}</th>
                    <th className={cx(ui.th, "text-right")}>{t.highest}</th>
                    <th className={cx(ui.th, "text-right")}>{t.scored}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.summary.map((s) => {
                    const last = s.key === "total" || s.key === "overall";
                    return (
                      <tr key={s.key} className={last ? "bg-slate-50/70 font-semibold" : undefined}>
                        <td className={ui.td}>
                          {s.key === "total" ? t.total : s.key === "overall" ? m.common.overall : names[s.key]}
                          <span className="ml-1 text-xs font-normal text-slate-500">
                            {s.outOf == null ? t.band : `/ ${formatPoints(s.outOf)}`}
                          </span>
                        </td>
                        <td className={cx(ui.td, "text-right tabular-nums")}>{show(s.avg, s.outOf)}</td>
                        <td className={cx(ui.td, "text-right tabular-nums")}>{show(s.min, s.outOf)}</td>
                        <td className={cx(ui.td, "text-right tabular-nums")}>{show(s.max, s.outOf)}</td>
                        <td className={cx(ui.td, "text-right tabular-nums text-slate-500")}>
                          {s.count} / {stats.attempts}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">{t.scoredHelp}</p>
          </section>

          {hardest.length > 0 && (
            <section>
              <h2 className="mb-1 text-lg font-semibold text-slate-900">{t.hardest}</h2>
              <p className="mb-3 text-sm text-slate-500">{fmt(t.hardestHelp, { n: Math.round(HARD * 100) })}</p>
              <ul className="flex flex-wrap gap-2">
                {hardest.map((q) => (
                  <li key={`${q.section}-${q.n}`} className="rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-800 ring-1 ring-red-200">
                    {names[q.section]} · {fmt(t.questionShort, { n: q.n })} — <strong>{pct(q.rate)}</strong>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {stats.questions.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold text-slate-900">{t.questions}</h2>
              <div className={cx(ui.card, "overflow-x-auto")}>
                <table className="w-full">
                  <thead className="border-b border-slate-100 bg-slate-50/70">
                    <tr>
                      <th className={ui.th}>{t.part}</th>
                      <th className={cx(ui.th, "text-right")}>{t.question}</th>
                      <th className={ui.th}>{t.answer}</th>
                      <th className={cx(ui.th, "text-right")}>{t.correct}</th>
                      <th className={cx(ui.th, "text-right")}>{t.blank}</th>
                      <th className={cx(ui.th, "text-right")}>{t.rate}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.questions.map((q) => (
                      <tr key={`${q.section}-${q.n}`} className={q.rate < HARD ? "bg-red-50/50" : undefined}>
                        <td className={cx(ui.td, "text-slate-500")}>{names[q.section]}</td>
                        <td className={cx(ui.td, "text-right tabular-nums")}>{q.n}</td>
                        <td className={cx(ui.td, "max-w-64 truncate")} title={q.answer}>
                          {q.answer}
                        </td>
                        <td className={cx(ui.td, "text-right tabular-nums")}>
                          {q.correct} / {q.total}
                        </td>
                        <td className={cx(ui.td, "text-right tabular-nums text-slate-500")}>{q.total - q.answered}</td>
                        <td className={cx(ui.td, "text-right font-semibold tabular-nums", q.rate < HARD ? "text-red-700" : "text-slate-900")}>
                          {pct(q.rate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
