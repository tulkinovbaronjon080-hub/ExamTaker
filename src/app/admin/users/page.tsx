import { and, asc, count, eq, gt, isNotNull, isNull, notInArray, or } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge, cx, PageHeader, ui } from "@/components/ui";
import { db } from "@/db";
import { attempts, loginFailures, tests, users } from "@/db/schema";
import { dateFormatter, getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { ownSubjects } from "@/lib/subject-rules";
import { allSubjects } from "@/lib/subjects";
import { CreateUserForm, ImportStudentsForm, UserActions } from "./UserForms";

export const metadata: Metadata = { title: "Users" };

// Adding a long student list (hashing hundreds of first passwords) can take a while.
export const maxDuration = 120;

// Red means danger elsewhere, so no role wears it: admin is the strongest neutral, staff are blue.
const ROLE_TONE = { admin: "dark", teacher: "blue", student: "gray" } as const;

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const [me, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = m.users;
  const texts = { users: t, common: m.common };
  const sp = await searchParams;
  const groupFilter = typeof sp.group === "string" ? sp.group : "";
  const own = ownSubjects(me);
  const [rows, groupRows, locks, subjects, elsewhere] = await Promise.all([
    db
      .select({ user: users, attempts: count(attempts.id) })
      .from(users)
      .leftJoin(attempts, eq(attempts.userId, users.id))
      .where(
        groupFilter === "-"
          ? and(eq(users.role, "student"), isNull(users.groupName))
          : groupFilter
            ? eq(users.groupName, groupFilter)
            : undefined,
      )
      .groupBy(users.id)
      .orderBy(asc(users.role), asc(users.groupName), asc(users.name)),
    db.selectDistinct({ group: users.groupName }).from(users).where(isNotNull(users.groupName)).orderBy(asc(users.groupName)),
    db.select().from(loginFailures).where(gt(loginFailures.lockedUntil, new Date())),
    allSubjects(),
    // Students with results in subjects this teacher does not see: only others may delete them.
    own
      ? db
          .selectDistinct({ userId: attempts.userId })
          .from(attempts)
          .innerJoin(tests, eq(attempts.testId, tests.id))
          .where(or(isNull(tests.subject), notInArray(tests.subject, own)))
      : [],
  ]);
  const notMine = new Set(elsewhere.map((x) => x.userId));
  const groups = groupRows.map((g) => g.group!).filter(Boolean);
  const locked = new Set(locks.map((l) => l.login));

  return (
    <>
      <PageHeader
        title={t.title}
        description={me.role === "admin" ? t.descAdmin : t.descTeacher}
      />
      {/* Suggestions for every group field on the page. */}
      <datalist id="group-list">
        {groups.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      {groups.length > 0 && (
        <nav aria-label={t.group} className="mb-5 flex flex-wrap gap-2">
          {[
            ["", t.allGroups],
            ...groups.map((g) => [g, g]),
            ["-", t.noGroup],
          ].map(([value, label]) => (
            <Link
              key={value || "all"}
              href={value ? `/admin/users?group=${encodeURIComponent(value)}` : "/admin/users"}
              aria-current={groupFilter === value ? "page" : undefined}
              className={cx(
                "rounded-full px-3.5 py-1.5 text-sm font-medium transition",
                groupFilter === value ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      {/* The forms fold away above the list, so the list gets the full width. */}
      <details className="group mb-6">
        <summary
          className={cx(
            ui.btn,
            ui.btnSecondary,
            "inline-flex cursor-pointer list-none items-center gap-2 select-none [&::-webkit-details-marker]:hidden",
          )}
        >
          {t.addPanel}
          <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className="size-4 transition group-open:rotate-180">
            <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" />
          </svg>
        </summary>
        <div className="mt-4 grid items-start gap-6 lg:grid-cols-2">
          <ImportStudentsForm texts={texts} />
          <CreateUserForm canCreateStaff={me.role === "admin"} texts={texts} />
        </div>
      </details>
      <div className={cx(ui.card, "overflow-x-auto")}>
          <table className="w-full">
            <thead className="border-b border-slate-100 bg-slate-50/70">
              <tr>
                <th className={ui.th}>{t.colName}</th>
                <th className={ui.th}>{t.colRole}</th>
                <th className={cx(ui.th, "text-center")}>{t.colTests}</th>
                <th className={ui.th}>{t.colJoined}</th>
                <th className={ui.th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ user: u, attempts: n }) => {
                const canManage = u.id !== me.id && (me.role === "admin" || u.role === "student");
                return (
                  <tr key={u.id} className="hover:bg-slate-50/60">
                    <td className={ui.td}>
                      <p className="font-medium text-slate-900">
                        {u.name} {u.id === me.id && <span className="text-xs font-normal text-slate-500">{m.common.you}</span>}
                      </p>
                      <p className="text-xs text-slate-500">
                        {u.login}
                        {u.groupName && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{u.groupName}</span>}
                      </p>
                      {u.role === "teacher" && (
                        <p className="mt-1 text-xs text-slate-600">
                          {m.common.subject}: {u.subjects?.join(", ") || m.common.allSubjects}
                        </p>
                      )}
                      {u.mustChangePassword && (
                        <p className="mt-1 text-xs text-amber-700">{t.temporary}</p>
                      )}
                      {locked.has(u.login) && <p className="mt-1 text-xs text-red-700">{t.lockedOut}</p>}
                    </td>
                    <td className={ui.td}>
                      <Badge tone={ROLE_TONE[u.role]}>{m.common.roleShort[u.role]}</Badge>
                    </td>
                    <td className={cx(ui.td, "text-center tabular-nums")}>{n}</td>
                    <td className={cx(ui.td, "whitespace-nowrap text-slate-500")}>{formatDate(u.createdAt)}</td>
                    <td className={cx(ui.td, "text-right")}>{canManage && (
                        <UserActions
                          userId={u.id}
                          name={u.name}
                          group={u.groupName}
                          isStudent={u.role === "student"}
                          canDelete={!notMine.has(u.id)}
                          subjects={me.role === "admin" && u.role === "teacher" ? { all: subjects, own: u.subjects ?? [] } : null}
                          texts={texts}
                        />
                      )}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
      </div>
    </>
  );
}
