"use client";

import { useTransition } from "react";
import { togglePublished } from "../actions";

export function PublishToggle({
  testId,
  published,
  labels,
}: {
  testId: number;
  published: boolean;
  /** "Published" / "Draft" in the interface language. */
  labels: { on: string; off: string };
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={published}
      disabled={pending}
      onClick={() => start(() => togglePublished(testId))}
      className="group inline-flex items-center gap-2 text-sm disabled:opacity-60"
    >
      <span
        className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${published ? "bg-emerald-500" : "bg-slate-300"}`}
      >
        {/* The knob slides with transform (no layout work), and can reverse mid-way if clicked again. */}
        <span
          className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out group-active:scale-90 ${published ? "translate-x-4" : "translate-x-0"}`}
        />
      </span>
      <span className={published ? "text-emerald-700" : "text-slate-500"}>{published ? labels.on : labels.off}</span>
    </button>
  );
}
