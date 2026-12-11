import type { Metadata } from "next";
import { Suspense } from "react";
import bcrypt from "bcryptjs";
import { inArray } from "drizzle-orm";
import { io } from "next/cache";
import { Icon } from "@/components/icons";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getLocale, getMessages } from "@/i18n/server";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

/**
 * Sign-in is the first step of the rehearsal, so it wears the exam's own world: the navy bar of the
 * computer-delivered test above a quiet grey page, the story on the left (or above, on a phone) and
 * the candidate sign-in card on the right.
 */
export default function LoginPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[#eef0f3] text-slate-900">
      <header className="bg-[#1e3a8a] text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-10">
          <span className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-white text-xs font-black text-[#1e3a8a]">EP</span>
            <span className="text-base font-semibold sm:text-lg">English Exam Platform</span>
          </span>
          <Suspense fallback={<span className="h-9 w-28 rounded-lg bg-white/10" />}>
            <Language />
          </Suspense>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 py-6 sm:px-10 sm:py-10">
        <div className="grid flex-1 items-center gap-8 lg:grid-cols-[1fr_26rem] lg:gap-20">
          <Suspense fallback={<div className="h-40" />}>
            <Hero />
          </Suspense>

          <main className="w-full rounded-2xl border border-[#d4d7dd] bg-white p-6 shadow-[0_12px_32px_-16px_rgb(17_24_39/0.25)] sm:p-8">
            <Suspense fallback={<div className="h-80 animate-pulse rounded-xl bg-slate-50" />}>
              <SignInPanel />
            </Suspense>
          </main>
        </div>

        <Suspense fallback={null}>
          <Disclaimer />
        </Suspense>
      </div>
    </div>
  );
}

async function Language() {
  const [locale, m] = await Promise.all([getLocale(), getMessages()]);
  return <LanguageSwitcher locale={locale} label={m.common.language} tone="dark" />;
}

/** The story, in the interface language. Below desktop width only the headline stays, above the card. */
async function Hero() {
  const t = (await getMessages()).login;
  return (
    <section className="max-w-xl">
      <h1 className="text-3xl leading-[1.1] font-bold tracking-tight text-balance sm:text-4xl lg:text-5xl">
        {t.heroTitle} <span className="text-[#1e3a8a]">{t.heroAccent}</span>
      </h1>
      <ul className="mt-10 hidden space-y-6 lg:block">
        {t.features.map(([title, text]) => (
          <li key={title} className="flex gap-4">
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-[#1e3a8a] text-white">
              <Icon name="check" className="size-4" />
            </span>
            <div>
              <p className="font-semibold">{title}</p>
              <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-600">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function SignInPanel() {
  const [m, demo] = await Promise.all([getMessages(), workingDemoAccounts()]);
  return (
    <>
      <h2 className="text-2xl font-bold tracking-tight">{m.login.welcome}</h2>
      <p className="mt-1.5 text-sm text-slate-600">{m.login.subtitle}</p>
      <LoginForm t={m.login} demo={demo} />
    </>
  );
}

/** The seed's demo accounts (scripts/seed.ts). */
const DEMO = [
  { login: "admin@ielts.local", password: "admin123" },
  { login: "teacher@ielts.local", password: "teacher123" },
  { login: "student@ielts.local", password: "student123" },
];

/**
 * Development only: the demo accounts that exist in this database and still have their demo password,
 * so the hint never offers a login that fails (and locks the account after a few tries).
 */
async function workingDemoAccounts(): Promise<{ login: string; password: string }[]> {
  if (process.env.NODE_ENV === "production") return [];
  // Read at request time: the check reads the database and the clock (bcrypt), never the static shell.
  await io();
  const rows = await db
    .select({ login: users.login, hash: users.passwordHash })
    .from(users)
    .where(inArray(users.login, DEMO.map((d) => d.login)));
  const checked = await Promise.all(
    DEMO.map(async (d) => {
      const row = rows.find((r) => r.login === d.login);
      return row && (await bcrypt.compare(d.password, row.hash)) ? d : null;
    }),
  );
  return checked.filter((d) => d != null);
}

async function Disclaimer() {
  const t = (await getMessages()).login;
  return <p className="mt-8 text-xs leading-relaxed text-slate-600">{t.disclaimer}</p>;
}
