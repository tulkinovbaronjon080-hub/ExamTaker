import { and, count, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge, cx, EmptyState, PageHeader, ui, SectionChip } from "@/components/ui";
import { db } from "@/db";
import { attempts, tests, users } from "@/db/schema";
import { fmt } from "@/i18n";
import { dateFormatter, getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { subjectScope } from "@/lib/subjects";
import { subjectsOf } from "@/components/TestFilter";
import { countQuestions } from "@/lib/test-schema";
import { BinButtons } from "./BinButtons";
import { PreviewButton } from "./PreviewButton";
import { PublishToggle } from "./PublishToggle";

export const metadata: Metadata = { title: "Tests" };

export default async function TestsPage({ searchParams }: PageProps<"/admin/tests">) {
  const [me, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const tt = m.tests;
  const all = await db
    .select({ test: tests, attempts: count(attempts.id) })
    .from(tests)
    .leftJoin(attempts, eq(attempts.testId, tests.id))
    .where(subjectScope(me))
    .groupBy(tests.id)
    .orderBy(desc(tests.updatedAt));
  const kept = all.filter((r) => !r.test.deletedAt);
  const subjects = subjectsOf(kept.map((r) => r.test));
  const { subject: asked } = await searchParams;
  const subject = subjects.find((s) => s === asked) ?? null;
  const rows = subject ? kept.filter((r) => r.test.subject === subject) : kept;
  const bin = all.filter((r) => r.test.deletedAt);
  // Students in a test right now, so hiding it can say who is affected.
  const liveRows = await db
    .select({ testId: attempts.testId, n: count(attempts.id) })
    .from(attempts)
    .innerJoin(users, eq(attempts.userId, users.id))
    .where(and(eq(attempts.status, "in_progress"), eq(users.role, "student")))
    .groupBy(attempts.testId);
  const live = new Map(liveRows.map((r) => [r.testId, r.n]));
  const toggleLabels = {
    on: tt.published,
    off: tt.draft,
    unpublishLive: tt.unpublishLive,
    unpublishConfirm: tt.unpublishConfirm,
    nowHidden: tt.nowHidden,
    nowVisible: tt.nowVisible,
    undo: tt.undo,
    cancel: m.common.cancel,
  };

  return (
    <>
      <PageHeader
        title={tt.title}
        description={tt.description}
        actions={
          <Link href="/admin/tests/new" className={cx(ui.btn, ui.btnPrimary)}>
            {tt.newTest}
          </Link>
        }
      />
      {subjects.length > 1 && (
        <nav aria-label={m.common.subject} className="mb-5 flex flex-wrap gap-2">
          {[null, ...subjects].map((s) => (
            <Link
              key={s ?? "all"}
              href={s ? `/admin/tests?subject=${encodeURIComponent(s)}` : "/admin/tests"}
              aria-current={subject === s ? "page" : undefined}
              className={cx(
                "rounded-full px-3.5 py-1.5 text-sm font-medium transition",
                subject === s ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
              )}
            >
              {s ?? m.common.allSubjects}
            </Link>
          ))}
        </nav>
      )}
      {rows.length === 0 ? (
        <EmptyState
          title={tt.emptyTitle}
          description={tt.emptyDesc}
          action={
            <Link href="/admin/tests/new" className={cx(ui.btn, ui.btnPrimary)}>
              {tt.create}
            </Link>
          }
        />
      ) : (
        <>
        {/* Phones: one card per test, with the publish switch and Try it in reach. */}
        <ul className="space-y-3 sm:hidden">
          {rows.map(({ test: t, attempts: n }) => {
            const c = countQuestions(t.content);
            return (
              <li key={t.id} className={cx(ui.card, "p-4")}>
                <Link href={`/admin/tests/${t.id}`} className="font-semibold text-slate-900 hover:text-indigo-700">
                  {t.title}
                </Link>
                <p className="mt-0.5 text-xs text-slate-600">
                  {t.subject ?? m.common[t.content.format ?? "ielts"]} · {tt.colAttempts}: {n} ·{" "}
                  {formatDate(t.updatedAt)}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.listening > 0 && <SectionChip section="listening">L · {c.listening}Q</SectionChip>}
                  {c.reading > 0 && <SectionChip section="reading">R · {c.reading}Q</SectionChip>}
                  {c.grammar > 0 && <SectionChip section="grammar">G · {c.grammar}Q</SectionChip>}
                  {c.vocabulary > 0 && <SectionChip section="vocabulary">V · {c.vocabulary}Q</SectionChip>}
                  {c.mcq > 0 && <SectionChip section="mcq">MCQ · {c.mcq}</SectionChip>}
                  {c.writing > 0 && <SectionChip section="writing">W · {fmt(tt.tasks, { n: c.writing })}</SectionChip>}
                  {c.speaking > 0 && <SectionChip section="speaking">S · {c.speaking}Q</SectionChip>}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <PublishToggle testId={t.id} published={t.published} live={live.get(t.id) ?? 0} labels={toggleLabels} />
                  <PreviewButton testId={t.id} label={tt.preview} help={tt.previewHelp} compact />
                </div>
              </li>
            );
          })}
        </ul>
        <div className={cx(ui.card, "hidden overflow-x-auto sm:block")}>
          <table className="w-full">
            <thead className="border-b border-slate-100 bg-slate-50/70">
              <tr>
                <th className={ui.th}>{tt.colTitle}</th>
                <th className={ui.th}>{tt.colSections}</th>
                <th className={cx(ui.th, "text-center")}>{tt.colAttempts}</th>
                <th className={ui.th}>{tt.colUpdated}</th>
                <th className={ui.th}>{tt.colVisibility}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ test: t, attempts: n }) => {
                const c = countQuestions(t.content);
                return (
                  <tr key={t.id} className="hover:bg-slate-50/60">
                    <td className={cx(ui.td, "font-medium text-slate-900")}>
                      <Link href={`/admin/tests/${t.id}`} className="hover:text-indigo-600">
                        {t.title}
                      </Link>
                      {t.subject && <p className="text-xs font-normal text-slate-600">{t.subject}</p>}
                    </td>
                    <td className={ui.td}>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge>{m.common[t.content.format ?? "ielts"]}</Badge>
                        {c.listening > 0 && <SectionChip section="listening">L · {c.listening}Q</SectionChip>}
                        {c.reading > 0 && <SectionChip section="reading">R · {c.reading}Q</SectionChip>}
                        {c.grammar > 0 && <SectionChip section="grammar">G · {c.grammar}Q</SectionChip>}
                        {c.vocabulary > 0 && <SectionChip section="vocabulary">V · {c.vocabulary}Q</SectionChip>}
                        {c.mcq > 0 && <SectionChip section="mcq">MCQ · {c.mcq}</SectionChip>}
                  {c.writing > 0 && <SectionChip section="writing">W · {fmt(tt.tasks, { n: c.writing })}</SectionChip>}
                        {c.speaking > 0 && <SectionChip section="speaking">S · {c.speaking}Q</SectionChip>}
                      </div>
                    </td>
                    <td className={cx(ui.td, "text-center tabular-nums")}>{n}</td>
                    <td className={cx(ui.td, "text-slate-500")}>{formatDate(t.updatedAt)}</td>
                    <td className={ui.td}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <PublishToggle testId={t.id} published={t.published} live={live.get(t.id) ?? 0} labels={toggleLabels} />
                        <PreviewButton testId={t.id} label={tt.preview} help={tt.previewHelp} compact />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
      {bin.length > 0 && (
        <details className={cx(ui.card, "mt-6 p-5")}>
          <summary className="cursor-pointer font-semibold text-slate-900">{fmt(tt.bin, { n: bin.length })}</summary>
          <p className="mt-1 text-sm text-slate-600">{tt.binHelp}</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {bin.map(({ test: t, attempts: n }) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="min-w-0">
                  <span className="block font-medium text-slate-900">{t.title}</span>
                  <span className="text-xs text-slate-600">
                    {tt.colAttempts}: {n} · {fmt(tt.binSince, { date: formatDate(t.deletedAt) })}
                  </span>
                </span>
                <BinButtons
                  testId={t.id}
                  canPurge={me.role === "admin"}
                  labels={{ restore: tt.restore, purge: tt.purge, confirm: fmt(tt.purgeConfirm, { title: t.title, n }), cancel: m.common.cancel }}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
