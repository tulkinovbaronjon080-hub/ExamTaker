"use client";

import { useTransition } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { cx, ui } from "@/components/ui";
import { closeStalled } from "../actions";

/** For a student who stopped: submit what they have, or remove an attempt that was never begun. */
export function CloseButton({ attemptId, remove, label, confirm, cancel }: { attemptId: number; remove: boolean; label: string; confirm: string; cancel: string }) {
  const [pending, start] = useTransition();
  const [confirmUI, ask] = useConfirm();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          if (await ask({ message: confirm, confirmLabel: label, cancelLabel: cancel, danger: remove })) start(() => closeStalled(attemptId, remove));
        }}
        className={cx(ui.btn, remove ? ui.btnDanger : ui.btnSecondary, "px-3 py-1.5 text-xs")}
      >
        {label}
      </button>
      {confirmUI}
    </>
  );
}
