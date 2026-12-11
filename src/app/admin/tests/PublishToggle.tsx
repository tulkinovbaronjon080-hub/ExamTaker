"use client";

import { useEffect, useState, useTransition } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { fmt } from "@/i18n/fmt";
import { togglePublished } from "../actions";

export function PublishToggle({
  testId,
  published,
  live = 0,
  labels,
}: {
  testId: number;
  published: boolean;
  /** Students taking this test right now. */
  live?: number;
  /** Texts in the interface language. */
  labels: {
    on: string;
    off: string;
    unpublishLive: string;
    unpublishConfirm: string;
    nowHidden: string;
    nowVisible: string;
    undo: string;
    cancel: string;
  };
}) {
  const [pending, start] = useTransition();
  const [confirmUI, ask] = useConfirm();
  // After a change, an Undo stays next to the switch for a few seconds.
  const [undoable, setUndoable] = useState(false);
  useEffect(() => {
    if (!undoable) return;
    const id = setTimeout(() => setUndoable(false), 8000);
    return () => clearTimeout(id);
  }, [undoable]);

  async function toggle() {
    // Hiding a test while students are in it deserves a second look; they can still finish.
    if (published && live > 0) {
      const ok = await ask({
        message: fmt(labels.unpublishLive, { n: live }),
        confirmLabel: labels.unpublishConfirm,
        cancelLabel: labels.cancel,
      });
      if (!ok) return;
    }
    start(() => togglePublished(testId));
    setUndoable(true);
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        role="switch"
        aria-checked={published}
        disabled={pending}
        onClick={() => void toggle()}
        className="group inline-flex min-h-10 items-center gap-2 text-sm disabled:opacity-60"
      >
        <span
          className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${published ? "bg-emerald-600" : "bg-slate-400"}`}
        >
          {/* The knob slides with transform (no layout work), and can reverse mid-way if clicked again. */}
          <span
            className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out group-active:scale-90 ${published ? "translate-x-4" : "translate-x-0"}`}
          />
        </span>
        <span className={published ? "text-emerald-800" : "text-slate-600"}>{published ? labels.on : labels.off}</span>
      </button>
      {undoable && !pending && (
        <span role="status" className="animate-fade-in inline-flex items-center gap-2 text-xs text-slate-600">
          {published ? labels.nowVisible : labels.nowHidden}
          <button
            type="button"
            onClick={() => {
              setUndoable(false);
              start(() => togglePublished(testId));
            }}
            className="font-semibold text-indigo-700 underline underline-offset-2 hover:text-indigo-900"
          >
            {labels.undo}
          </button>
        </span>
      )}
      {confirmUI}
    </span>
  );
}
