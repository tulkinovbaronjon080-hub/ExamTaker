import { count, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ResultCell } from "@/components/results";
import { cx, EmptyState, PageHeader, StatusBadge, ui } from "@/components/ui";
import { db } from "@/db";
import { attempts, tests, users } from "@/db/schema";
import { dateFormatter, getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Overview" };

export default async function AdminOverview() {
  const [, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = m.overview;

  const [[students], [testCount], [awaiting], recent] = await Promise.all([
    db.select({ n: count() }).from(users).where(eq(users.role, "student")),
    db.select({ n: count() }).from(tests),
    db.select({ n: count() }).from(attempts).where(eq(attempts.status, "submitted")),
    db
      .select({ attempt: attempts, testTitle: tests.title, content: tests.content, studentName: users.name })
      .from(attempts)
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .innerJoin(users, eq(attempts.userId, users.id))
      .orderBy(desc(attempts.startedAt))
      .limit(8),
  ]);

  const stats = [
    { label: t.students, value: students.n, href: "/admin/users" },
    { label: t.tests, value: testCount.n, href: "/admin/tests" },
    { label: t.awaiting, value: awaiting.n, href: "/admin/attempts?status=submitted", highlight: awaiting.n > 0 },
  ];

  return (
    <>
      <PageHeader title={t.title} description={t.description} />
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        {stats.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className={cx(
              ui.card,
              "group p-4 transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-indigo-600 sm:p-5",
              s.highlight && "ring-2 ring-amber-300",
            )}
          >
            <p className="text-xs text-slate-500 sm:text-sm">{s.label}</p>
            <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-3xl">{s.value}</p>
            {/* A hover hint: pointer screens only (touch screens never hover). */}
            <p className="mt-3 hidden text-xs font-medium text-indigo-600 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100 sm:block">
              {m.common.open}
            </p>
          </Link>
        ))}
      </div>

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
                <th className={ui.th}>{m.common.started}</th>
                <th className={cx(ui.th, "text-center")}>{m.common.overall}</th>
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
                  <td className={cx(ui.td, "text-slate-500")}>{formatDate(a.startedAt)}</td>
                  <td className={cx(ui.td, "text-center")}>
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
