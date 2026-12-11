import Link from "next/link";
import { Suspense } from "react";
import { UserMenu, UserMenuSkeleton } from "@/components/UserMenu";
import { getMessages } from "@/i18n/server";
import { AdminNav, NavSkeleton } from "./AdminNav";

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="bg-slate-950 px-4 py-4 lg:sticky lg:top-0 lg:h-dvh lg:py-6">
        <Link href="/admin" className="mb-0 flex items-center gap-3 px-2 lg:mb-8">
          <span className="grid size-9 place-items-center rounded-xl bg-indigo-500 text-xs font-black text-white">EP</span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold text-white">English Exam Platform</span>
            <Suspense fallback={<span className="block h-4" />}>
              <StaffPanelLabel />
            </Suspense>
          </span>
        </Link>
        <div className="mt-4 lg:mt-0">
          <Suspense fallback={<NavSkeleton />}>
            <StaffNav />
          </Suspense>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-end border-b border-slate-200/80 bg-white/80 px-4 backdrop-blur sm:px-6">
          <Suspense fallback={<UserMenuSkeleton />}>
            <UserMenu />
          </Suspense>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
      </div>
    </div>
  );
}

async function StaffNav() {
  const m = await getMessages();
  return <AdminNav labels={m.nav} />;
}

async function StaffPanelLabel() {
  const m = await getMessages();
  return <span className="block text-xs text-slate-400">{m.common.staffPanel}</span>;
}
