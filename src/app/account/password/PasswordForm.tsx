"use client";

import { PASSWORD_MIN } from "@/lib/passwords";
import { useActionState } from "react";
import { changePassword, type PasswordState } from "@/app/actions/auth";
import { cx, ui } from "@/components/ui";
import type { Messages } from "@/i18n";

export function PasswordForm({ t, saving }: { t: Messages["account"]; saving: string }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePassword, {});
  return (
    <form action={action} className="mt-8 space-y-5">
      <div>
        <label htmlFor="current" className={ui.label}>
          {t.current}
        </label>
        <input
          id="current"
          name="current"
          type="password"
          autoComplete="current-password"
          required
          className={cx(ui.input, "py-2.5")}
        />
      </div>
      <div>
        <label htmlFor="next" className={ui.label}>
          {t.next}
        </label>
        <input
          id="next"
          name="next"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          required
          aria-describedby="next-hint"
          className={cx(ui.input, "py-2.5")}
        />
        <p id="next-hint" className="mt-1 text-xs text-slate-500">
          {t.nextHint}
        </p>
      </div>
      <div>
        <label htmlFor="confirm" className={ui.label}>
          {t.confirm}
        </label>
        <input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          required
          className={cx(ui.input, "py-2.5")}
        />
      </div>
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-200">
          {t.changed}
        </p>
      )}
      <button type="submit" disabled={pending} className={cx(ui.btn, ui.btnPrimary, "w-full py-2.5")}>
        {pending ? saving : t.save}
      </button>
    </form>
  );
}
