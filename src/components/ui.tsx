import Link from "next/link";
import { TIME_ZONE } from "@/lib/time";
import { Icon } from "@/components/icons";

/** Shared class names so pages stay visually consistent. */
export const ui = {
  // Every button variant shows the same keyboard focus ring, and gives a little under the finger
  // (not for people who ask for less motion, nor on a disabled button).
  btn: "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 active:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:active:scale-100 disabled:opacity-50",
  btnPrimary: "bg-indigo-600 text-white shadow-sm hover:bg-indigo-500 active:bg-indigo-700",
  btnSecondary: "border border-slate-200 bg-white text-slate-800 shadow-sm hover:bg-slate-50",
  btnDanger: "border border-red-200 bg-white text-red-600 hover:bg-red-50",
  btnGhost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
  input:
    "block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none",
  label: "mb-1.5 block text-sm font-medium text-slate-700",
  card: "rounded-2xl border border-slate-200/80 bg-white shadow-sm",
  th: "px-4 py-3 text-left text-xs font-semibold tracking-wide text-slate-500 uppercase",
  td: "px-4 py-3 text-sm text-slate-700",
};

/** One colour per exam section, the same on every page (student cards, staff lists, results). */
export const SECTION_TONE = {
  listening: "bg-sky-50 text-sky-800 ring-sky-200",
  reading: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  grammar: "bg-rose-50 text-rose-800 ring-rose-200",
  vocabulary: "bg-teal-50 text-teal-800 ring-teal-200",
  mcq: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  writing: "bg-violet-50 text-violet-800 ring-violet-200",
  speaking: "bg-amber-50 text-amber-800 ring-amber-200",
} as const;

export function SectionChip({ section, children }: { section: keyof typeof SECTION_TONE; children: React.ReactNode }) {
  return (
    <span className={cx("inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", SECTION_TONE[section])}>
      {children}
    </span>
  );
}

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-balance text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-pretty text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

const BADGE_TONES = {
  gray: "bg-slate-100 text-slate-700 ring-slate-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-700 ring-amber-200",
  blue: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  dark: "bg-slate-800 text-white ring-slate-800",
};

export function Badge({ tone = "gray", children }: { tone?: keyof typeof BADGE_TONES; children: React.ReactNode }) {
  return (
    <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", BADGE_TONES[tone])}>
      {children}
    </span>
  );
}

type AttemptStatus = "in_progress" | "submitted" | "graded";
const STATUS_TONE = { in_progress: "blue", submitted: "amber", graded: "green" } as const;

/** Attempt status; `labels` is messages.common.statuses in the interface language. */
export function StatusBadge({ status, labels }: { status: AttemptStatus; labels: Record<AttemptStatus, string> }) {
  return <Badge tone={STATUS_TONE[status]}>{labels[status]}</Badge>;
}

/** A band score bubble; shows a dash when the band isn't available yet. */
export function Band({ value, size = "md" }: { value: number | null | undefined; size?: "md" | "lg" }) {
  const big = size === "lg";
  if (value == null) {
    return (
      <span aria-label="no band yet" className={cx("font-bold text-slate-400 tabular-nums", big ? "text-4xl" : "text-lg")}>—</span>
    );
  }
  const tone = value >= 7 ? "text-emerald-700" : value >= 5.5 ? "text-indigo-600" : "text-amber-700";
  return (
    <span className={cx("font-bold tabular-nums", tone, big ? "text-4xl" : "text-lg")}>{value.toFixed(1)}</span>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-14 text-center">
      <p className="font-semibold text-slate-800">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
      <Icon name="arrowLeft" className="size-4" />
      {children}
    </Link>
  );
}

export function formatDate(d: Date | null | undefined) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE }).format(d);
}
