"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Messages } from "@/i18n";

/** 20×20 outline icons, one stroke weight (drawn for this menu). */
const ICONS = {
  overview: "M3.5 3.5h5v5h-5zM11.5 3.5h5v5h-5zM3.5 11.5h5v5h-5zM11.5 11.5h5v5h-5z",
  tests: "M5.5 2.5h6l3 3v12h-9zM11.5 2.5v3h3M8 9.5h4.5M8 12.5h4.5",
  live: "M10 11.25a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5ZM6.6 13.4a4.8 4.8 0 0 1 0-6.8M13.4 6.6a4.8 4.8 0 0 1 0 6.8M4.2 15.8a8.2 8.2 0 0 1 0-11.6M15.8 4.2a8.2 8.2 0 0 1 0 11.6",
  submissions: "M2.5 11.5 4.6 4.3a1 1 0 0 1 1-.8h8.8a1 1 0 0 1 1 .8l2.1 7.2v4a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1zM2.5 11.5h4l1 2h5l1-2h4",
  stats: "M3.5 16.5h13M5.5 16.5v-5M10 16.5v-10M14.5 16.5v-7",
  users: "M7.5 9a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5ZM2.5 16.5a5 5 0 0 1 10 0M13 4a2.5 2.5 0 0 1 0 4.8M14.5 11.6a4.5 4.5 0 0 1 3 4.4",
} as const;

const LINKS = [
  { href: "/admin", key: "overview" },
  { href: "/admin/tests", key: "tests" },
  { href: "/admin/live", key: "live" },
  { href: "/admin/attempts", key: "submissions" },
  { href: "/admin/stats", key: "stats" },
  { href: "/admin/users", key: "users" },
] as const;

function NavIcon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-[18px] shrink-0">
      <path d={ICONS[name]} />
    </svg>
  );
}

// Phones: one row that scrolls sideways on its own, so it never widens the page; its edges fade to show
// there is more. Desktop: a column.
const NAV =
  "scroll-fade-x -mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:[mask-image:none]";

/** Staff navigation in the interface language. usePathname() is runtime data, so render inside <Suspense>. */
export function AdminNav({ labels }: { labels: Messages["nav"] }) {
  const pathname = usePathname();
  const ref = useRef<HTMLElement>(null);
  // On a phone the strip scrolls; keep the current page in view (Statistics and Users sit off-screen).
  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [pathname]);
  return (
    <nav ref={ref} className={NAV}>
      {LINKS.map((l) => {
        const active = pathname != null && (l.href === "/admin" ? pathname === "/admin" : pathname.startsWith(l.href));
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-indigo-400 ${
              active ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"
            }`}
          >
            <span className={active ? "text-indigo-300" : "opacity-80"}>
              <NavIcon name={l.key} />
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
    <div aria-hidden className={NAV}>
      {LINKS.map((l) => (
        <span key={l.href} className="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-slate-600">
          <NavIcon name={l.key} />
          <span className="h-3 w-20 animate-pulse rounded bg-white/10" />
        </span>
      ))}
    </div>
  );
}
