import { and, desc, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ScoreCells } from "@/components/results";
import { Badge, cx, EmptyState, PageHeader, StatusBadge, ui } from "@/components/ui";
import { db } from "@/db";
import { type Attempt, type AttemptStatus, tests } from "@/db/schema";
import { dateFormatter, getLocale, getMessages } from "@/i18n/server";
import { aiConfigured, sweepAiGrading } from "@/lib/ai-grading";
import { aiProgress, canAskAi } from "@/lib/ai-grading-core";
import { AutoRefresh } from "@/components/AutoRefresh";
import { AiCheckButton } from "./AiCheckButton";
import { EmailButton } from "./EmailButton";
import { warningCount } from "@/lib/camera-watch";
import { mailConfigured } from "@/lib/mailer";
import { subjectScope } from "@/lib/subjects";
import { SubjectSelect, TestOptions } from "@/components/TestFilter";
import { emailDue } from "@/lib/result-email";
import { requireUser } from "@/lib/auth";
import { fmt } from "@/i18n/fmt";
import { dayValue, filtersToQuery, parseResultFilters, singleDay } from "@/lib/result-table";
import { findResults } from "@/lib/results-query";
import { closeExpiredAttempts } from "@/lib/attempts";
import { studentGroups } from "@/lib/groups";
import { TIME_ZONE } from "@/lib/time";
import { ResultCell } from "@/components/results";

export const metadata: Metadata = { title: "Submissions" };

/** Time for the AI marking that runs after the response is sent (see lib/ai-grading.ts). */
export const maxDuration = 120;

const FILTERS: (AttemptStatus | null)[] = [null, "submitted", "graded", "in_progress"];
const dayLabel = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: TIME_ZONE });

/** Beside the status: AI is checking this writing, it waits in the queue, or AI marked it (and when). */
function AiState({
  attempt,
  progress,
  t,
  markedAt,
}: {
  attempt: Attempt;
  progress: ReturnType<typeof aiProgress>;
  t: { aiBadge: string; aiRunning: string; aiWaiting: string };
  markedAt: (d: Date) => string;
}) {
  const ai = attempt.feedback.ai;
  if (progress === "running") {
    return (
      <Badge tone="blue">
        <span aria-hidden className="mr-1.5 size-2 animate-pulse rounded-full bg-indigo-600 motion-reduce:animate-none" />
        {t.aiRunning}
      </Badge>
    );
  }
  if (progress === "waiting") return <Badge>{t.aiWaiting}</Badge>;
  if (ai?.status !== "done") return null;
  return (
    <>
      <Badge tone="blue">{t.aiBadge}</Badge>
      <span className="text-xs whitespace-nowrap text-slate-500">{markedAt(new Date(ai.at))}</span>
    </>
  );
}

/** Submissions on one page of the list. */
const PAGE_SIZE = 100;

export default async function AttemptsPage({ searchParams }: PageProps<"/admin/attempts">) {
  const [me, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = m.submissions;
  // Attempts whose time ran out while the student was away join the list as submitted.
  await closeExpiredAttempts();
  await sweepAiGrading(await getLocale());
  const query = await searchParams;
  const filters = parseResultFilters(query);
  const [rows, testList, groups] = await Promise.all([
    findResults(filters, me),
    db.select({ id: tests.id, title: tests.title, subject: tests.subject }).from(tests).where(and(isNull(tests.deletedAt), subjectScope(me))).orderBy(desc(tests.createdAt)),
    studentGroups(),
  ]);
  // The buttons work on everything the filters match; the table shows it a page at a time.
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(query.page)) || 1));
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageHref = (n: number) => {
    const q = filtersToQuery(filters);
    return `/admin/attempts${q}${q ? "&" : "?"}page=${n}`;
  };
  // Writings in this list that AI can (re)check, and those already in its queue.
  const ai = aiConfigured();
  const ask = ai ? rows.filter((r) => canAskAi(r.attempt, r.content)) : [];
  const askIds = ask.map((r) => r.attempt.id);
  const again = ask.filter((r) => r.attempt.status === "graded").length;
  const progress = new Map(rows.map((r) => [r.attempt.id, ai ? aiProgress(r.attempt, r.content) : null]));
  const running = [...progress.values()].filter((x) => x === "running").length;
  const waiting = [...progress.values()].filter((x) => x === "waiting").length;
  // Marked results their students have not been sent yet (or that have changed since).
  const mailIds = mailConfigured() ? rows.filter((r) => emailDue(r.attempt, r.content)).map((r) => r.attempt.id) : [];
  const narrowed = Boolean(filters.testId || filters.subject || filters.group || filters.from || filters.to);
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
          <>
            {/* Exports what the list shows (the filters below apply). */}
            <a href={`/api/export${filtersToQuery(filters)}`} download className={cx(ui.btn, ui.btnSecondary)}>
              {t.export}
            </a>
            {/* One day's Excel, tucked away until needed so the list stays the first thing on the page. */}
            <details className="relative">
              <summary className={cx(ui.btn, ui.btnSecondary, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                {t.dayTitle}
              </summary>
              <form
                method="get"
                action="/api/export"
                className="absolute left-0 z-30 mt-2 w-[min(24rem,calc(100vw-2rem))] space-y-3 sm:right-0 sm:left-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xl"
              >
                {filters.subject && <input type="hidden" name="subject" value={filters.subject} />}
                <p className="text-sm text-slate-600">{t.dayHelp}</p>
                <div>
                  <label htmlFor="d-test" className={ui.label}>
                    {m.common.test}
                  </label>
                  <select id="d-test" name="test" defaultValue={filters.testId ?? ""} className={ui.input}>
                    <option value="">{t.allTests}</option>
                    <TestOptions list={testList} />
                  </select>
                </div>
                {groupSelect("d-group")}
                <div>
                  <label htmlFor="d-day" className={ui.label}>
                    {t.day}
                  </label>
                  <input id="d-day" name="day" type="date" required defaultValue={today} className={ui.input} />
                </div>
                <button type="submit" className={cx(ui.btn, ui.btnPrimary, "w-full")}>
                  {t.dayExport}
                </button>
              </form>
            </details>
          </>
        }
      />

      {/* Narrows the list below (and the Excel export at the top of the page). */}
      <form method="get" className={cx(ui.card, "mb-5 flex flex-wrap items-end gap-3 p-4")}>
        {filters.status && <input type="hidden" name="status" value={filters.status} />}
        <h2 className="basis-full font-semibold text-slate-900">{t.filterTitle}</h2>
        <SubjectSelect id="f-subject" list={testList} value={filters.subject} label={m.common.subject} all={m.common.allSubjects} />
        <div className="min-w-56 flex-1">
          <label htmlFor="f-test" className={ui.label}>
            {m.common.test}
          </label>
          <select id="f-test" name="test" defaultValue={filters.testId ?? ""} className={ui.input}>
            <option value="">{t.allTests}</option>
            <TestOptions list={testList} />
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
            href={`/admin/attempts${filtersToQuery(filters, { testId: null, subject: null, group: null, from: null, to: null })}`}
            className={cx(ui.btn, ui.btnGhost)}
          >
            {t.clear}
          </Link>
        )}
        {/* The date fields show the browser's own format (often mm/dd/yyyy); say the range plainly. */}
        {(filters.from || filters.to) && (
          <p className="basis-full text-xs text-slate-600">
            {fmt(t.showing, {
              range: [filters.from, filters.to]
                .map((d) => (d ? dayLabel.format(d) : "…"))
                .filter((x, i, all) => i === 0 || x !== all[0])
                .join(" – "),
            })}
          </p>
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
      {(askIds.length > 0 || running + waiting > 0 || mailConfigured()) && (
        <div className="mb-5 flex flex-wrap items-center gap-3 empty:hidden">
          {askIds.length > 0 && (
            <AiCheckButton
              attemptIds={askIds}
              label={fmt(t.aiCheckList, { n: askIds.length })}
              confirm={{
                message: fmt(t.aiCheckConfirm, { n: askIds.length, again: again }),
                confirmLabel: t.aiCheckStart,
                cancelLabel: m.common.cancel,
              }}
            />
          )}
          {mailConfigured() && (
            <EmailButton
              attemptIds={mailIds}
              label={fmt(m.email.sendList, { n: mailIds.length })}
              confirm={{
                message: fmt(m.email.confirmList, { n: mailIds.length }),
                confirmLabel: m.email.send,
                cancelLabel: m.common.cancel,
              }}
              t={m.email}
            />
          )}
          {running + waiting > 0 && (
            <p role="status" className="text-sm font-medium text-indigo-800">
              <AutoRefresh seconds={15} />
              {fmt(t.aiQueue, { running, waiting })}
            </p>
          )}
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState title={t.emptyTitle} description={t.emptyDesc} />
      ) : (
        <>
        {/* Phones: who, which test, the result and the Grade link; the section scores from sm up. */}
        <ul className="space-y-2 sm:hidden">
          {shown.map(({ attempt: a, testTitle, content, studentName }) => (
            <li key={a.id}>
              <Link href={`/admin/attempts/${a.id}`} className={cx(ui.card, "flex items-center gap-3 p-4 hover:bg-slate-50")}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">{studentName}</span>
                  <span className="mt-0.5 block truncate text-xs text-slate-600">{testTitle}</span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={a.status} labels={m.common.statuses} />
                      <AiState attempt={a} progress={progress.get(a.id) ?? null} t={t} markedAt={formatDate} />
                    </span>
                    {(a.leftCount ?? 0) > 0 && (
                      <span className="text-xs font-medium text-red-700">{fmt(t.leftPage, { n: a.leftCount ?? 0 })}</span>
                    )}
                    {warningCount(a.cameraWarnings) > 0 && (
                      <span className="text-xs font-medium text-red-700">{fmt(t.camera, { n: warningCount(a.cameraWarnings) })}</span>
                    )}
                  </span>
                </span>
                <span className="text-right">
                  <ResultCell attempt={a} content={content} />
                  <span className="mt-1 block text-xs font-semibold text-indigo-700">
                    {a.status === "submitted" ? t.grade : m.common.open}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className={cx(ui.card, "hidden overflow-x-auto sm:block")}>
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
              {shown.map(({ attempt: a, testTitle, content, studentName, studentLogin, studentGroup, photoAt }) => (
                <tr key={a.id} className="hover:bg-slate-50/60">
                  <td className={ui.td}>
                    {photoAt && (
                      // eslint-disable-next-line @next/next/no-img-element -- private, served by our own route
                      <img
                        src={`/api/photos/${a.id}`}
                        alt={fmt(m.examPhoto.alt, { name: studentName })}
                        loading="lazy"
                        width={64}
                        height={48}
                        className="float-left mr-3 h-12 w-16 rounded-md bg-slate-100 object-cover"
                      />
                    )}
                    <p className="font-medium text-slate-900">{studentName}</p>
                    <p className="text-xs text-slate-500">
                      {studentLogin}
                      {studentGroup && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{studentGroup}</span>}
                    </p>
                    {(a.leftCount ?? 0) > 0 && (
                      <p className="mt-1 text-xs font-medium text-red-700">{fmt(t.leftPage, { n: a.leftCount ?? 0 })}</p>
                    )}
                    {warningCount(a.cameraWarnings) > 0 && (
                      <p className="mt-1 text-xs font-medium text-red-700">{fmt(t.camera, { n: warningCount(a.cameraWarnings) })}</p>
                    )}
                    {a.retakeAllowed && <p className="mt-1 text-xs text-indigo-700">{t.retakeGiven}</p>}
                  </td>
                  <td className={ui.td}>{testTitle}</td>
                  <td className={cx(ui.td, "whitespace-nowrap text-slate-500")}>{formatDate(a.submittedAt)}</td>
                  <ScoreCells attempt={a} content={content} />
                  <td className={ui.td}>
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={a.status} labels={m.common.statuses} />
                      <AiState attempt={a} progress={progress.get(a.id) ?? null} t={t} markedAt={formatDate} />
                    </span>
                    {a.emailed && (
                      <span className="mt-1 block text-xs text-slate-500">{fmt(m.email.sentAt, { date: formatDate(new Date(a.emailed.at)) })}</span>
                    )}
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
        <nav aria-label={t.pages} className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <p>{fmt(t.pageRange, { from: (page - 1) * PAGE_SIZE + 1, to: (page - 1) * PAGE_SIZE + shown.length, all: rows.length })}</p>
          {pages > 1 && (
            <span className="flex gap-2">
              {page > 1 && (
                <Link href={pageHref(page - 1)} className={cx(ui.btn, ui.btnSecondary)}>
                  {t.pagePrev}
                </Link>
              )}
              {page < pages && (
                <Link href={pageHref(page + 1)} className={cx(ui.btn, ui.btnSecondary)}>
                  {t.pageNext}
                </Link>
              )}
            </span>
          )}
        </nav>
        </>
      )}
    </>
  );
}
