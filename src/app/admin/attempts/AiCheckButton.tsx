"use client";

import { useTransition } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { cx, ui } from "@/components/ui";
import { requestAiCheck } from "../actions";

/** Puts writings in the AI queue: one from its own page, or every one in the filtered list (after a question). */
export function AiCheckButton({
  attemptIds,
  label,
  confirm,
  className,
}: {
  attemptIds: number[];
  label: string;
  confirm?: { message: string; confirmLabel: string; cancelLabel: string };
  className?: string;
}) {
  const [pending, start] = useTransition();
  const [confirmUI, ask] = useConfirm();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          if (confirm && !(await ask(confirm))) return;
          start(() => requestAiCheck(attemptIds));
        }}
        className={cx(ui.btn, ui.btnSecondary, className)}
      >
        {label}
      </button>
      {confirmUI}
    </>
  );
}
