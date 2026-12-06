import { asc, count, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { Badge, cx, PageHeader, ui } from "@/components/ui";
import { db } from "@/db";
import { attempts, users } from "@/db/schema";
import { dateFormatter, getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { CreateUserForm, ImportStudentsForm, UserActions } from "./UserForms";

export const metadata: Metadata = { title: "Users" };

// Adding a long student list (hashing hundreds of first passwords) can take a while.
export const maxDuration = 120;

const ROLE_TONE = { admin: "red", teacher: "blue", student: "gray" } as const;

export default async function UsersPage() {
  const [me, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = m.users;
  const texts = { users: t, common: m.common };
  const rows = await db
    .select({ user: users, attempts: count(attempts.id) })
    .from(users)
    .leftJoin(attempts, eq(attempts.userId, users.id))
    .groupBy(users.id)
    .orderBy(asc(users.role), asc(users.name));

  return (
    <>
      <PageHeader
        title={t.title}
        description={me.role === "admin" ? t.descAdmin : t.descTeacher}
      />
      <div className="grid gap-8 xl:grid-cols-[1fr_22rem]">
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
                        {u.name} {u.id === me.id && <span className="text-xs font-normal text-slate-400">{m.common.you}</span>}
                      </p>
                      <p className="text-xs text-slate-500">{u.login}</p>
                      {u.mustChangePassword && (
                        <p className="mt-1 text-xs text-amber-700">{t.temporary}</p>
                      )}
                    </td>
                    <td className={ui.td}>
                      <Badge tone={ROLE_TONE[u.role]}>{m.common.roleShort[u.role]}</Badge>
                    </td>
                    <td className={cx(ui.td, "text-center tabular-nums")}>{n}</td>
                    <td className={cx(ui.td, "whitespace-nowrap text-slate-500")}>{formatDate(u.createdAt)}</td>
                    <td className={cx(ui.td, "text-right")}>{canManage && <UserActions userId={u.id} name={u.name} texts={texts} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="space-y-6">
          <ImportStudentsForm texts={texts} />
          <CreateUserForm canCreateStaff={me.role === "admin"} texts={texts} />
        </div>
      </div>
    </>
  );
}
