import { desc } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ScoreCells } from "@/components/results";
import { cx, EmptyState, PageHeader, StatusBadge, ui } from "@/components/ui";
import { db } from "@/db";
import { type AttemptStatus, tests } from "@/db/schema";
import { dateFormatter, getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { dayValue, filtersToQuery, parseResultFilters } from "@/lib/result-table";
import { findResults } from "@/lib/results-query";

export const metadata: Metadata = { title: "Submissions" };

const FILTERS: (AttemptStatus | null)[] = [null, "submitted", "graded", "in_progress"];

export default async function AttemptsPage({ searchParams }: PageProps<"/admin/attempts">) {
  const [, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = m.submissions;
  const filters = parseResultFilters(await searchParams);
  const [rows, testList] = await Promise.all([
    findResults(filters, 200),
    db.select({ id: tests.id, title: tests.title }).from(tests).orderBy(desc(tests.createdAt)),
  ]);
  const narrowed = Boolean(filters.testId || filters.from || filters.to);

  return (
    <>
      <PageHeader
        title={t.title}
        description={t.description}
        actions={
          <a href={`/api/export${filtersToQuery(filters)}`} download className={cx(ui.btn, ui.btnSecondary)}>
            {t.export}
          </a>
        }
      />

      <form method="get" className={cx(ui.card, "mb-5 flex flex-wrap items-end gap-3 p-4")}>
        {filters.status && <input type="hidden" name="status" value={filters.status} />}
        <div className="min-w-56 flex-1">
          <label htmlFor="f-test" className={ui.label}>
            {m.common.test}
          </label>
          <select id="f-test" name="test" defaultValue={filters.testId ?? ""} className={ui.input}>
            <option value="">{t.allTests}</option>
            {testList.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-from" className={ui.label}>
            {t.from}
          </label>
          <input id="f-from" name="from" type="date" defaultValue={dayValue(filters.from)} className={ui.input} />
        </div>
        <div>
          <label htmlFor="f-to" className={ui.label}>
            {t.to}
          </label>
          <input id="f-to" name="to" type="date" defaultValue={dayValue(filters.to)} className={ui.input} />
        </div>
        <button type="submit" className={cx(ui.btn, ui.btnPrimary)}>
          {t.show}
        </button>
        {narrowed && (
          <Link
            href={`/admin/attempts${filtersToQuery(filters, { testId: null, from: null, to: null })}`}
            className={cx(ui.btn, ui.btnGhost)}
          >
            {t.clear}
          </Link>
        )}
      </form>

      <div className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map((f) => {
          const active = filters.status === f;
          return (
            <Link
              key={f ?? "all"}
              href={`/admin/attempts${filtersToQuery(filters, { status: f })}`}
              className={cx(
                "rounded-full px-3.5 py-1.5 text-sm font-medium transition",
                active ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
              )}
            >
              {f ? m.common.statuses[f] : t.filterAll}
            </Link>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t.emptyTitle} description={t.emptyDesc} />
      ) : (
        <div className={cx(ui.card, "overflow-x-auto")}>
          <table className="w-full">
            <thead className="border-b border-slate-100 bg-slate-50/70">
              <tr>
                <th className={ui.th}>{m.common.student}</th>
                <th className={ui.th}>{m.common.test}</th>
                <th className={ui.th}>{m.common.submitted}</th>
                {["L", "R", "W", "S", m.common.overall].map((h) => (
                  <th key={h} className={cx(ui.th, "text-center")}>
                    {h}
                  </th>
                ))}
                <th className={ui.th}>{m.common.status}</th>
                <th className={ui.th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ attempt: a, testTitle, content, studentName, studentEmail }) => (
                <tr key={a.id} className="hover:bg-slate-50/60">
                  <td className={ui.td}>
                    <p className="font-medium text-slate-900">{studentName}</p>
                    <p className="text-xs text-slate-500">{studentEmail}</p>
                  </td>
                  <td className={ui.td}>{testTitle}</td>
                  <td className={cx(ui.td, "whitespace-nowrap text-slate-500")}>{formatDate(a.submittedAt)}</td>
                  <ScoreCells attempt={a} content={content} />
                  <td className={ui.td}>
                    <StatusBadge status={a.status} labels={m.common.statuses} />
                  </td>
                  <td className={cx(ui.td, "text-right whitespace-nowrap")}>
                    <Link href={`/admin/attempts/${a.id}`} className="font-medium text-indigo-600 hover:text-indigo-500">
                      {a.status === "submitted" ? t.grade : m.common.open}
                    </Link>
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
