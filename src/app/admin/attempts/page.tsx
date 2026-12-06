import { desc } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ScoreCells } from "@/components/results";
import { cx, EmptyState, PageHeader, StatusBadge, ui } from "@/components/ui";
import { db } from "@/db";
import { type AttemptStatus, tests } from "@/db/schema";
import { dateFormatter, getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { fmt } from "@/i18n/fmt";
import { dayValue, filtersToQuery, parseResultFilters, singleDay } from "@/lib/result-table";
import { findResults } from "@/lib/results-query";
import { studentGroups } from "@/lib/groups";

export const metadata: Metadata = { title: "Submissions" };

const FILTERS: (AttemptStatus | null)[] = [null, "submitted", "graded", "in_progress"];

export default async function AttemptsPage({ searchParams }: PageProps<"/admin/attempts">) {
  const [, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = m.submissions;
  const filters = parseResultFilters(await searchParams);
  const [rows, testList, groups] = await Promise.all([
    findResults(filters, 200),
    db.select({ id: tests.id, title: tests.title }).from(tests).orderBy(desc(tests.createdAt)),
    studentGroups(),
  ]);
  const narrowed = Boolean(filters.testId || filters.group || filters.from || filters.to);
  const groupSelect = (id: string) =>
    groups.length > 0 && (
      <div className="min-w-36">
        <label htmlFor={id} className={ui.label}>
          {t.group}
        </label>
        <select id={id} name="group" defaultValue={filters.group ?? ""} className={ui.input}>
          <option value="">{t.allGroups}</option>
          {groups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </div>
    );
  // The day the one-day export starts on: the filtered day, else today.
  const today = singleDay(filters) ?? dayValue(new Date());
  // Grading not finished yet among the shown submissions: the export would have gaps.
  const ungraded = rows.filter((r) => r.attempt.status === "submitted").length;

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

      {/* One-click Excel for everyone who took a test on a given day (downloads; the page stays). */}
      <form method="get" action="/api/export" className={cx(ui.card, "mb-5 p-4")}>
        <h2 className="font-semibold text-slate-900">{t.dayTitle}</h2>
        <p className="mt-1 text-sm text-slate-500">{t.dayHelp}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <label htmlFor="d-test" className={ui.label}>
              {m.common.test}
            </label>
            <select id="d-test" name="test" defaultValue={filters.testId ?? ""} className={ui.input}>
              <option value="">{t.allTests}</option>
              {testList.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          </div>
          {groupSelect("d-group")}
          <div>
            <label htmlFor="d-day" className={ui.label}>
              {t.day}
            </label>
            <input id="d-day" name="day" type="date" required defaultValue={today} className={ui.input} />
          </div>
          <button type="submit" className={cx(ui.btn, ui.btnPrimary)}>
            {t.dayExport}
          </button>
        </div>
      </form>

      {/* Narrows the list below (and the Excel export at the top of the page). */}
      <form method="get" className={cx(ui.card, "mb-5 flex flex-wrap items-end gap-3 p-4")}>
        {filters.status && <input type="hidden" name="status" value={filters.status} />}
        <h2 className="basis-full font-semibold text-slate-900">{t.filterTitle}</h2>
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
        {groupSelect("f-group")}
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
            href={`/admin/attempts${filtersToQuery(filters, { testId: null, group: null, from: null, to: null })}`}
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
      {narrowed && ungraded > 0 && filters.status !== "submitted" && (
        <p role="status" className="mb-5 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          {fmt(t.ungraded, { n: ungraded })}{" "}
          <Link href={`/admin/attempts${filtersToQuery(filters, { status: "submitted" })}`} className="font-medium underline">
            {t.showUngraded}
          </Link>
        </p>
      )}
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
              {rows.map(({ attempt: a, testTitle, content, studentName, studentLogin, studentGroup }) => (
                <tr key={a.id} className="hover:bg-slate-50/60">
                  <td className={ui.td}>
                    <p className="font-medium text-slate-900">{studentName}</p>
                    <p className="text-xs text-slate-500">
                      {studentLogin}
                      {studentGroup && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{studentGroup}</span>}
                    </p>
                    {(a.leftCount ?? 0) > 0 && (
                      <p className="mt-1 text-xs font-medium text-red-700">{fmt(t.leftPage, { n: a.leftCount ?? 0 })}</p>
                    )}
                    {a.retakeAllowed && <p className="mt-1 text-xs text-indigo-700">{t.retakeGiven}</p>}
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
