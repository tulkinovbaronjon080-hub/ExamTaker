"use client";

import { createContext, use, useCallback, useEffect, useRef, useState } from "react";
import { cx, ui } from "@/components/ui";

type Ask = {
  message: string;
  /** The verb on the confirm button, e.g. "Delete test" (never a bare "OK"). */
  confirmLabel: string;
  cancelLabel: string;
  /** Destructive: the confirm button is red. */
  danger?: boolean;
};

export type AskFn = (a: Omit<Ask, "cancelLabel"> & { cancelLabel?: string }) => Promise<boolean>;

/** Lets components deep inside a form ask through the dialog their page renders (see TestEditor). */
export const ConfirmContext = createContext<AskFn | null>(null);

/** The page's confirm dialog, or the browser's own when no page provides one. */
export function useAsk(): AskFn {
  const ask = use(ConfirmContext);
  return ask ?? (async (a) => window.confirm(a.message));
}

/**
 * An in-app replacement for window.confirm(): buttons name their action, in the interface language,
 * and the safe choice has focus. A native <dialog> gives Esc to cancel and keeps focus inside.
 *
 *   const [confirmUI, ask] = useConfirm();
 *   if (await ask({ message, confirmLabel: t.deleteTest, cancelLabel: common.cancel, danger: true })) …
 *   return <>{confirmUI}…</>;
 */
export function useConfirm(): [React.ReactNode, (a: Ask) => Promise<boolean>] {
  const [open, setOpen] = useState<Ask | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback((a: Ask) => {
    resolver.current?.(false);
    setOpen(a);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const answer = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpen(null);
  }, []);

  return [open ? <ConfirmDialog {...open} onAnswer={answer} /> : null, ask];
}

function ConfirmDialog({ message, confirmLabel, cancelLabel, danger, onAnswer }: Ask & { onAnswer: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const returnTo = document.activeElement as HTMLElement | null;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => {
      dialog.close();
      returnTo?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onAnswer(false);
      }}
      onClick={(e) => e.target === e.currentTarget && onAnswer(false)}
      aria-labelledby="confirm-message"
      className="animate-pop-in m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:animate-fade-in backdrop:bg-slate-950/40 backdrop:backdrop-blur-[2px]"
    >
      <div className="p-6">
        <p id="confirm-message" className="text-base leading-relaxed text-pretty">
          {message}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={() => onAnswer(false)} className={cx(ui.btn, ui.btnSecondary)}>
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => onAnswer(true)}
            className={cx(ui.btn, danger ? "bg-red-600 text-white shadow-sm hover:bg-red-500 active:bg-red-700" : ui.btnPrimary)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
