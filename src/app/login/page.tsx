import type { Metadata } from "next";
import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { getLocale, getMessages } from "@/i18n/server";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -top-40 -left-40 size-[32rem] rounded-full bg-indigo-600/30 blur-3xl" />
        <div className="pointer-events-none absolute -right-32 -bottom-48 size-[28rem] rounded-full bg-sky-500/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-white text-sm font-black text-slate-950">EP</span>
          <span className="text-lg font-semibold">English Exam Platform</span>
        </div>
        <Suspense fallback={<div className="relative mt-auto" />}>
          <Hero />
        </Suspense>
      </aside>

      <main className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-slate-950 text-sm font-black text-white">EP</span>
            <span className="text-lg font-semibold">English Exam Platform</span>
          </div>
          <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-slate-50" />}>
            <SignInPanel />
          </Suspense>
        </div>
      </main>
    </div>
  );
}

/** The left-hand story, in the interface language. */
async function Hero() {
  const t = (await getMessages()).login;
  return (
    <>
      <div className="relative mt-auto max-w-lg">
        <h1 className="text-4xl leading-tight font-bold tracking-tight">
          {t.heroTitle} <span className="text-indigo-300">{t.heroAccent}</span>
        </h1>
        <ul className="mt-10 space-y-6">
          {t.features.map(([title, text]) => (
            <li key={title} className="flex gap-4">
              <span className="mt-1 grid size-6 shrink-0 place-items-center rounded-full bg-indigo-500/20 text-xs text-indigo-200 ring-1 ring-indigo-400/40">
                ✓
              </span>
              <div>
                <p className="font-semibold">{title}</p>
                <p className="mt-0.5 text-sm text-slate-400">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p className="relative mt-16 text-xs text-slate-500">{t.disclaimer}</p>
    </>
  );
}

async function SignInPanel() {
  const [locale, m] = await Promise.all([getLocale(), getMessages()]);
  return (
    <>
      <div className="mb-6 flex justify-end">
        <LanguageSwitcher locale={locale} label={m.common.language} />
      </div>
      <h2 className="text-2xl font-bold tracking-tight text-slate-900">{m.login.welcome}</h2>
      <p className="mt-1 text-sm text-slate-500">{m.login.subtitle}</p>
      <LoginForm t={m.login} />
    </>
  );
}
