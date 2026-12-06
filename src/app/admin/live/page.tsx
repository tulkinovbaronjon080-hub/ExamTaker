import { and, asc, desc, eq, gte, ne, type SQL } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { cx, EmptyState, PageHeader, ui } from "@/components/ui";
import { db } from "@/db";
import { attempts, tests, users } from "@/db/schema";
import { fmt } from "@/i18n";
import { getMessages } from "@/i18n/server";
import { availableSections, sectionDeadline, serverNow } from "@/lib/attempts";
import { requireUser } from "@/lib/auth";
import { studentGroups } from "@/lib/groups";
import { dayIn, startOfDay } from "@/lib/time";

export const metadata: Metadata = { title: "Live" };

/** No answer saved for this long while a section runs: the student may have lost the connection. */
const QUIET_MS = 3 * 60_000;

function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Who is taking a test right now: section, time left, when their answers were last saved and how
 * often they left the exam page. Refreshes itself every 15 seconds.
 */
export default async function LivePage({ searchParams }: PageProps<"/admin/live">) {
  const [, m] = await Promise.all([requireUser(["admin", "teacher"]), getMessages()]);
  const t = m.live;
  const sp = await searchParams;
  const testId = Number(sp.test) || null;
  const group = typeof sp.group === "string" && sp.group ? sp.group : null;

  const where: SQL[] = [eq(attempts.status, "in_progress")];
  if (testId) where.push(eq(attempts.testId, testId));
  if (group) where.push(eq(users.groupName, group));
  const [y, mo, d] = dayIn(new Date()).split("-").map(Number);
  const finishedWhere: SQL[] = [ne(attempts.status, "in_progress"), gte(attempts.submittedAt, startOfDay(y, mo, d))];
  if (testId) finishedWhere.push(eq(attempts.testId, testId));
  if (group) finishedWhere.push(eq(users.groupName, group));

  const [rows, finished, testList, groups] = await Promise.all([
    db
      .select({ attempt: attempts, content: tests.content, testTitle: tests.title, name: users.name, login: users.login, group: users.groupName })
      .from(attempts)
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .innerJoin(users, eq(attempts.userId, users.id))
      .where(and(...where))
      .orderBy(asc(users.groupName), asc(users.name)),
    db
      .select({ id: attempts.id })
      .from(attempts)
      .innerJoin(users, eq(attempts.userId, users.id))
      .where(and(...finishedWhere)),
    db.select({ id: tests.id, title: tests.title }).from(tests).where(eq(tests.published, true)).orderBy(desc(tests.createdAt)),
    studentGroups(),
  ]);
  const now = serverNow();

  return (
    <>
      <AutoRefresh seconds={15} />
      <PageHeader title={t.title} description={t.description} />

      <form method="get" className={cx(ui.card, "mb-5 flex flex-wrap items-end gap-3 p-4")}>
        <div className="min-w-56 flex-1">
          <label htmlFor="l-test" className={ui.label}>
            {m.common.test}
          </label>
          <select id="l-test" name="test" defaultValue={testId ?? ""} className={ui.input}>
            <option value="">{t.allTests}</option>
            {testList.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        </div>
        {groups.length > 0 && (
          <div className="min-w-36">
            <label htmlFor="l-group" className={ui.label}>
              {m.submissions.group}
            </label>
            <select id="l-group" name="group" defaultValue={group ?? ""} className={ui.input}>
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

      <div className="mb-5 flex flex-wrap gap-3 text-sm">
        <span className="rounded-full bg-indigo-50 px-3.5 py-1.5 font-medium text-indigo-700 ring-1 ring-indigo-200">
          {fmt(t.taking, { n: rows.length })}
        </span>
        <span className="rounded-full bg-emerald-50 px-3.5 py-1.5 font-medium text-emerald-700 ring-1 ring-emerald-200">
          {fmt(t.finishedToday, { n: finished.length })}
        </span>
        <span className="py-1.5 text-slate-500">{t.refreshNote}</span>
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
                <th className={ui.th}>{t.section}</th>
                <th className={cx(ui.th, "text-right")}>{t.timeLeft}</th>
                <th className={ui.th}>{t.lastSaved}</th>
                <th className={cx(ui.th, "text-center")}>{t.leftPage}</th>
                <th className={ui.th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ attempt: a, content, testTitle, name, login, group: g }) => {
                const order = availableSections(content);
                const deadline = sectionDeadline(a, content);
                const left = deadline == null ? null : deadline - now;
                const seen = a.lastSeenAt?.getTime() ?? a.sectionStartedAt?.getTime() ?? null;
                const quiet = left != null && left > 0 && seen != null && now - seen > QUIET_MS;
                return (
                  <tr key={a.id} className={cx("hover:bg-slate-50/60", quiet && "bg-amber-50/60")}>
                    <td className={ui.td}>
                      <p className="font-medium text-slate-900">{name}</p>
                      <p className="text-xs text-slate-500">
                        {login}
                        {g && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{g}</span>}
                      </p>
                    </td>
                    <td className={ui.td}>{testTitle}</td>
                    <td className={cx(ui.td, "whitespace-nowrap")}>
                      {a.currentSection ? m.common.sections[a.currentSection] : "—"}
                      {a.currentSection && (
                        <span className="text-slate-400">
                          {" "}
                          · {order.indexOf(a.currentSection) + 1}/{order.length}
                        </span>
                      )}
                    </td>
                    <td className={cx(ui.td, "text-right font-mono tabular-nums whitespace-nowrap")}>
                      {left == null ? (
                        <span className="font-sans text-slate-500">{t.instructions}</span>
                      ) : left > 0 ? (
                        <span className={left < 5 * 60_000 ? "text-amber-700" : "text-slate-900"}>{clock(left)}</span>
                      ) : (
                        <span className="font-sans text-slate-500">{t.timeOver}</span>
                      )}
                    </td>
                    <td className={cx(ui.td, "whitespace-nowrap text-sm", quiet ? "font-medium text-amber-800" : "text-slate-500")}>
                      {seen == null
                        ? "—"
                        : now - seen < 60_000
                          ? fmt(t.secondsAgo, { n: Math.max(0, Math.round((now - seen) / 1000)) })
                          : fmt(t.minutesAgo, { n: Math.round((now - seen) / 60_000) })}
                    </td>
                    <td className={cx(ui.td, "text-center tabular-nums", (a.leftCount ?? 0) > 0 && "font-semibold text-red-700")}>
                      {a.leftCount ?? 0}
                    </td>
                    <td className={cx(ui.td, "text-right")}>
                      <Link href={`/admin/attempts/${a.id}`} className="font-medium text-indigo-600 hover:text-indigo-500">
                        {m.common.open}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">{t.quietHelp}</p>
        </div>
      )}
    </>
  );
}
