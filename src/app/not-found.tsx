import { Suspense } from "react";
import { cx, ui } from "@/components/ui";
import { getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";

/** A wrong link, or a page that belongs to another login: say so, and name the login in use. */
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-slate-100 p-4 text-slate-900">
      <Suspense fallback={null}>
        <Message />
      </Suspense>
    </main>
  );
}

async function Message() {
  const [{ notFound: t }, user] = await Promise.all([getMessages(), getCurrentUser()]);
  return (
    <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <h1 className="text-xl font-bold">{t.title}</h1>
      <p className="mt-2 leading-relaxed text-slate-700">{t.text}</p>
      {user && <p className="mt-3 text-slate-700">{t.signedInAs.replace("{name}", () => `${user.name} (${user.login})`)}</p>}
      {/* A full load: proxy.ts sends each role to its own first page. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className={cx(ui.btn, ui.btnPrimary, "mt-6")}>
        {t.home}
      </a>
    </div>
  );
}
