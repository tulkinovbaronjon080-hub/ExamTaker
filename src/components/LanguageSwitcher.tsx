"use client";

import { useEffect, useTransition } from "react";
import { setLanguage } from "@/app/actions/language";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/i18n/locales";

/** Interface language picker (O‘zbekcha / Русский / English). Also keeps <html lang> in step. */
export function LanguageSwitcher({ locale, label }: { locale: Locale; label: string }) {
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
      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-medium text-slate-600 hover:border-slate-300 disabled:opacity-60"
    >
      {LOCALES.map((l) => (
        <option key={l} value={l}>
          {LOCALE_NAMES[l]}
        </option>
      ))}
    </select>
  );
}
