import Link from "next/link";
import { logout } from "@/app/actions/auth";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser, PASSWORD_PAGE } from "@/lib/auth";
import { LanguageSwitcher } from "./LanguageSwitcher";

// At least 40 px tall, so it is easy to hit on a phone.
const MENU_ITEM =
  "inline-flex min-h-10 items-center rounded-lg px-2 text-sm font-medium whitespace-nowrap text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 sm:px-2.5";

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
    <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
      <LanguageSwitcher locale={locale} label={m.common.language} />
      <div className="hidden min-w-0 text-right leading-tight md:block">
        <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
        <p className="text-xs text-slate-500">{m.common.roles[user.role]}</p>
      </div>
      <span
        title={user.name}
        className="hidden size-9 shrink-0 place-items-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700 sm:grid"
      >
        {initials}
      </span>
      {/* Students keep the password staff gave them: the link is for staff and forced changes only. */}
      {(user.role !== "student" || user.mustChangePassword) && (
        <Link href={PASSWORD_PAGE} className={MENU_ITEM}>
          {m.common.password}
        </Link>
      )}
      <form action={logout}>
        <button
          type="submit"
          className={MENU_ITEM}
        >
          {m.common.signOut}
        </button>
      </form>
    </div>
  );
}

export function UserMenuSkeleton() {
  return <div className="h-9 w-48 animate-pulse rounded-lg bg-slate-100 sm:w-64" />;
}
