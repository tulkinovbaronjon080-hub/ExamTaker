"use client";

import { useEffect, useTransition } from "react";
import { setLanguage } from "@/app/actions/language";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/i18n/locales";

/** Interface language picker (O‘zbekcha / Русский / English). Also keeps <html lang> in step. */
export function LanguageSwitcher({
  locale,
  label,
  tone = "light",
}: {
  locale: Locale;
  label: string;
  /** "dark": on the dark sign-in page. */
  tone?: "light" | "dark";
}) {
  const [pending, start] = useTransition();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <select
      value={locale}
      disabled={pending}
      aria-label={label}
      title={label}
      onChange={(e) => {
        const next = e.target.value;
        start(() => setLanguage(next));
      }}
      className={
        tone === "dark"
          ? "min-h-10 rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-sm font-medium text-slate-200 hover:border-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:opacity-60 [&>option]:bg-white [&>option]:text-slate-900"
          : "min-h-10 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm font-medium text-slate-600 hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
      }
    >
      {LOCALES.map((l) => (
        <option key={l} value={l}>
          {LOCALE_NAMES[l]}
        </option>
      ))}
    </select>
  );
}
