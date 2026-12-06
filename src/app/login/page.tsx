import type { Metadata } from "next";
import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { getLocale, getMessages } from "@/i18n/server";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

/**
 * One dark canvas at every width: the story on the left (or above, on a phone) and the sign-in
 * card on the right, so a narrow window keeps the brand instead of falling back to a bare form.
 */
export default function LoginPage() {
  return (
    <div className="relative isolate min-h-dvh overflow-hidden bg-slate-950 text-white">
      {/* Light from the brand colours, and a faint exam-paper grid that fades out towards the edges. */}
      <div aria-hidden className="pointer-events-none absolute -top-48 -left-40 -z-10 size-[36rem] rounded-full bg-indigo-600/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-40 -bottom-56 -z-10 size-[32rem] rounded-full bg-sky-500/15 blur-3xl" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-60"
        style={{
          backgroundImage:
            "linear-gradient(rgb(255 255 255 / 0.035) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.035) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(ellipse 70% 60% at 30% 40%, black, transparent)",
        }}
      />

      <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-5 py-5 sm:px-10 sm:py-8">
        <header className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-indigo-500 text-sm font-black text-white shadow-[0_6px_20px_-6px_rgb(99_102_241/0.8)]">
              EP
            </span>
            <span className="text-base font-semibold sm:text-lg">English Exam Platform</span>
          </span>
          <Suspense fallback={<span className="h-9 w-28 rounded-lg bg-white/5" />}>
            <Language />
          </Suspense>
        </header>

        <div className="grid flex-1 items-center gap-8 py-8 sm:py-12 lg:grid-cols-[1fr_26rem] lg:gap-20">
          <Suspense fallback={<div className="h-40" />}>
            <Hero />
          </Suspense>

          <main className="w-full rounded-2xl bg-white p-6 text-slate-900 shadow-[0_32px_64px_-24px_rgb(2_6_23/0.7)] ring-1 ring-white/10 sm:p-8">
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
        {t.heroTitle} <span className="text-indigo-300">{t.heroAccent}</span>
      </h1>
      <ul className="mt-10 hidden space-y-6 lg:block">
        {t.features.map(([title, text]) => (
          <li key={title} className="flex gap-4">
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/30">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="size-3.5">
                <path d="m4.5 10.5 3.5 3.5 7.5-8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <div>
              <p className="font-semibold">{title}</p>
              <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-400">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function SignInPanel() {
  const m = await getMessages();
  return (
    <>
      <h2 className="text-2xl font-bold tracking-tight">{m.login.welcome}</h2>
      <p className="mt-1.5 text-sm text-slate-500">{m.login.subtitle}</p>
      <LoginForm t={m.login} />
    </>
  );
}

async function Disclaimer() {
  const t = (await getMessages()).login;
  return <p className="text-xs leading-relaxed text-slate-400">{t.disclaimer}</p>;
}
