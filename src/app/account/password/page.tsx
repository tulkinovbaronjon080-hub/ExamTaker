import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { logout } from "@/app/actions/auth";
import { fmt } from "@/i18n";
import { getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { homeFor } from "@/lib/session-token";
import { PasswordForm } from "./PasswordForm";

export const metadata: Metadata = { title: "Change password" };

export default function PasswordPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-indigo-600 text-sm font-black text-white">EP</span>
          <span className="text-lg font-semibold">English Exam Platform</span>
        </div>
        <Suspense fallback={<div className="h-80 animate-pulse rounded-2xl bg-slate-100" />}>
          <PasswordPanel />
        </Suspense>
      </div>
    </main>
  );
}

async function PasswordPanel() {
  const [user, m] = await Promise.all([getCurrentUser(), getMessages()]);
  if (!user) redirect("/login");
  const forced = user.mustChangePassword;
  // Students keep the password the staff gave them, unless staff asked them to choose their own.
  if (user.role === "student" && !forced) redirect(homeFor(user.role));
  const t = m.account;
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">
        {forced ? t.titleForced : t.title}
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        {forced ? fmt(t.helloForced, { name: user.name }) : fmt(t.signedInAs, { email: user.login })}
      </p>
      <PasswordForm t={t} saving={m.common.saving} />
      {forced ? (
        <form action={logout} className="mt-6">
          <button type="submit" className="text-sm font-medium text-slate-500 hover:text-slate-900 hover:underline">
            {m.common.signOut}
          </button>
        </form>
      ) : (
        <Link href={homeFor(user.role)} className="mt-6 inline-block text-sm font-medium text-indigo-600 hover:underline">
          {t.back}
        </Link>
      )}
    </>
  );
}
