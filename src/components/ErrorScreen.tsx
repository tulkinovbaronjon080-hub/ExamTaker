"use client";

import { useEffect } from "react";
import { isLocale, type Locale, LOCALE_COOKIE, localeFromHeader } from "@/i18n/locales";

const TEXT: Record<Locale, { title: string; text: string; retry: string; home: string }> = {
  uz: { title: "Sahifada xatolik yuz berdi", text: "Saqlangan javoblaringiz o‘chib ketmaydi. Qayta urinib ko‘ring. Yordam bermasa, o‘qituvchiga ayting.", retry: "Qayta urinish", home: "Bosh sahifa" },
  ru: { title: "На странице произошла ошибка", text: "Сохранённые ответы не пропадут. Попробуйте ещё раз. Если не поможет, скажите преподавателю.", retry: "Попробовать ещё раз", home: "На главную" },
  en: { title: "Something went wrong on this page", text: "Your saved answers are not lost. Try again. If that does not help, tell your teacher.", retry: "Try again", home: "Home page" },
};

/** The chosen interface language, or the browser's: an error page cannot ask the server for it. */
function language(): Locale {
  if (typeof document === "undefined") return "uz";
  const chosen = new RegExp(`(?:^|; )${LOCALE_COOKIE}=(\\w+)`).exec(document.cookie)?.[1];
  return isLocale(chosen) ? chosen : (localeFromHeader(navigator.languages.join(",")) ?? "uz");
}

/** Shown in place of a page that failed. Plain styles only, so it also works when the layout itself is what broke. */
export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const t = TEXT[language()];
  return (
    <main suppressHydrationWarning className="grid min-h-dvh place-items-center bg-slate-100 p-4 text-slate-900">
      <div role="alert" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
        <h1 className="text-xl font-bold">{t.title}</h1>
        <p className="mt-2 leading-relaxed text-slate-700">{t.text}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={retry} className="min-h-11 rounded-lg bg-indigo-600 px-5 font-semibold text-white hover:bg-indigo-500">
            {t.retry}
          </button>
          {/* A full load, not a client navigation: whatever broke is left behind. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className="inline-flex min-h-11 items-center rounded-lg px-5 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">
            {t.home}
          </a>
        </div>
      </div>
    </main>
  );
}
