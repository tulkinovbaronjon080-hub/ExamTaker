"use client";

import { useTransition } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { cx, ui } from "@/components/ui";
import { purgeTest, restoreTest } from "../actions";

/** A test in the bin: bring it back, or (admins) delete it for good. */
export function BinButtons({
  testId,
  canPurge,
  labels,
}: {
  testId: number;
  canPurge: boolean;
  labels: { restore: string; purge: string; confirm: string; cancel: string };
}) {
  const [confirmUI, ask] = useConfirm();
  const [busy, start] = useTransition();
  return (
    <span className="flex flex-wrap gap-2">
      <button type="button" disabled={busy} onClick={() => start(() => restoreTest(testId))} className={cx(ui.btn, ui.btnSecondary)}>
        {labels.restore}
      </button>
      {canPurge && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (await ask({ message: labels.confirm, confirmLabel: labels.purge, cancelLabel: labels.cancel, danger: true })) start(() => purgeTest(testId));
          }}
          className={cx(ui.btn, ui.btnDanger)}
        >
          {labels.purge}
        </button>
      )}
      {confirmUI}
    </span>
  );
}
