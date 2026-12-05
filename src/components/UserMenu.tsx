import Link from "next/link";
import { logout } from "@/app/actions/auth";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser, PASSWORD_PAGE } from "@/lib/auth";
import { LanguageSwitcher } from "./LanguageSwitcher";

/** Signed-in user, language, password and sign-out. Reads cookies, so render it inside <Suspense>. */
export async function UserMenu() {
  const [user, locale, m] = await Promise.all([getCurrentUser(), getLocale(), getMessages()]);
  if (!user) return null;
  const initials = user.name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <div className="flex items-center gap-3">
      <LanguageSwitcher locale={locale} label={m.common.language} />
      <div className="hidden text-right leading-tight sm:block">
        <p className="text-sm font-semibold text-slate-900">{user.name}</p>
        <p className="text-xs text-slate-500">{m.common.roles[user.role]}</p>
      </div>
      <span className="grid size-9 place-items-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">
        {initials}
      </span>
      <Link
        href={PASSWORD_PAGE}
        className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
      >
        {m.common.password}
      </Link>
      <form action={logout}>
        <button
          type="submit"
          className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          {m.common.signOut}
        </button>
      </form>
    </div>
  );
}

export function UserMenuSkeleton() {
  return <div className="h-9 w-64 animate-pulse rounded-lg bg-slate-100" />;
}
