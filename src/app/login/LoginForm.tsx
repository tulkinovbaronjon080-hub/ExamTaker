"use client";

import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { login, type LoginState } from "@/app/actions/auth";
import { cx, ui } from "@/components/ui";
import type { Messages } from "@/i18n";

export function LoginForm({ t }: { t: Messages["login"] }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  // Sent here because the session ended: signed in on another computer, or the account was removed.
  const reason = useSearchParams().get("reason");
  const notice = reason === "elsewhere" ? t.signedInElsewhere : reason === "gone" ? t.sessionEnded : null;
  return (
    <form action={action} className="mt-8 space-y-5">
      {notice && !state.error && (
        <p role="status" className="animate-pop-in rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
          {notice}
        </p>
      )}
      <div>
        <label htmlFor="login" className={ui.label}>
          {t.email}
        </label>
        <input
          id="login"
          name="login"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={state.login}
          className={cx(ui.input, "py-2.5")}
          placeholder={t.loginPlaceholder}
        />
      </div>
      <div>
        <label htmlFor="password" className={ui.label}>
          {t.password}
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className={cx(ui.input, "py-2.5")}
        />
      </div>
      {state.error && (
        <p role="alert" className="animate-pop-in rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={cx(ui.btn, ui.btnPrimary, "w-full py-2.5")}>
        {pending ? t.signingIn : t.signIn}
      </button>
      {process.env.NODE_ENV !== "production" && (
        <div className="rounded-lg bg-slate-100 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
          <p className="font-semibold text-slate-700">{t.demoAccounts}</p>
          <p>admin@ielts.local / admin123</p>
          <p>teacher@ielts.local / teacher123</p>
          <p>student@ielts.local / student123</p>
        </div>
      )}
    </form>
  );
}
