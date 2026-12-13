"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { cx, ui } from "@/components/ui";
import type { Messages } from "@/i18n";
import { fmt } from "@/i18n/fmt";
import { emailResults } from "../actions";

/** How many emails one request sends. */
const BATCH = 5;

/** Sends results to the students' email: one student, or everyone in the filtered list who is waiting for theirs. */
export function EmailButton({
  attemptIds,
  label,
  confirm,
  t,
  className,
}: {
  attemptIds: number[];
  label: string;
  confirm: { message: string; confirmLabel: string; cancelLabel: string };
  t: Messages["email"];
  className?: string;
}) {
  const router = useRouter();
  const [confirmUI, ask] = useConfirm();
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    if (!(await ask(confirm))) return;
    // The list shrinks as results are sent; keep the one that was confirmed.
    const ids = attemptIds;
    setResult(null);
    let sent = 0;
    const failed: string[] = [];
    let problem: string | null = null;
    for (let i = 0; i < ids.length && !problem; i += BATCH) {
      setProgress({ done: i, all: ids.length });
      const r = await emailResults(ids.slice(i, i + BATCH)).catch(() => null);
      if (!r) {
        problem = t.lost;
        break;
      }
      sent += r.sent;
      failed.push(...r.failed);
      if (r.stop) problem = r.stop === "auth" ? t.stopAuth : t.stopLimit;
    }
    setProgress(null);
    setResult({
      ok: !problem && failed.length === 0,
      text: [fmt(t.sent, { n: sent }), failed.length > 0 && fmt(t.notSent, { names: failed.join(", ") }), problem].filter(Boolean).join(" "),
    });
    router.refresh();
  }

  return (
    <>
      {(attemptIds.length > 0 || progress) && (
        <button type="button" disabled={progress != null} onClick={send} className={cx(ui.btn, ui.btnSecondary, className)}>
          {progress ? fmt(t.sending, progress) : label}
        </button>
      )}
      {result && (
        <p role="status" className={cx("text-sm font-medium", result.ok ? "text-emerald-700" : "text-red-700")}>
          {result.text}
        </p>
      )}
      {confirmUI}
    </>
  );
}
