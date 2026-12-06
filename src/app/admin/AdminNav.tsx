"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Messages } from "@/i18n";

const LINKS = [
  { href: "/admin", key: "overview", icon: "◧" },
  { href: "/admin/tests", key: "tests", icon: "▤" },
  { href: "/admin/live", key: "live", icon: "●" },
  { href: "/admin/attempts", key: "submissions", icon: "✎" },
  { href: "/admin/stats", key: "stats", icon: "▥" },
  { href: "/admin/users", key: "users", icon: "◉" },
] as const;

/** Staff navigation in the interface language. usePathname() is runtime data, so render inside <Suspense>. */
export function AdminNav({ labels }: { labels: Messages["nav"] }) {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 lg:flex-col">
      {LINKS.map((l) => {
        const active = pathname != null && (l.href === "/admin" ? pathname === "/admin" : pathname.startsWith(l.href));
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
              active ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"
            }`}
          >
            <span aria-hidden className="w-4 text-center opacity-70">
              {l.icon}
            </span>
            {labels[l.key]}
          </Link>
        );
      })}
    </nav>
  );
}

/** Placeholder while the language is being read. */
export function NavSkeleton() {
  return (
    <div aria-hidden className="flex gap-1 lg:flex-col">
      {LINKS.map((l) => (
        <span key={l.href} className="flex items-center gap-3 rounded-lg px-3 py-2">
          <span className="w-4 text-center text-sm text-slate-600">{l.icon}</span>
          <span className="h-3 w-20 animate-pulse rounded bg-white/10" />
        </span>
      ))}
    </div>
  );
}
