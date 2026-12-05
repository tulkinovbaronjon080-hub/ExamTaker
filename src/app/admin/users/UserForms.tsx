"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { cx, ui } from "@/components/ui";
import type { Messages } from "@/i18n";
import { fmt } from "@/i18n/fmt";
import { createUser, deleteUser, resetPassword, type UserFormState } from "../actions";

/** Interface texts for the user forms, passed in by the server page. */
export type UserTexts = { users: Messages["users"]; common: Messages["common"] };

export function CreateUserForm({ canCreateStaff, texts }: { canCreateStaff: boolean; texts: UserTexts }) {
  const { users: t, common } = texts;
  const [state, action, pending] = useActionState<UserFormState, FormData>(createUser, {});
  return (
    <form action={action} className={cx(ui.card, "h-fit space-y-4 p-5")}>
      <h2 className="font-semibold text-slate-900">{t.addUser}</h2>
      <div>
        <label htmlFor="name" className={ui.label}>
          {t.fullName}
        </label>
        <input id="name" name="name" required className={ui.input} />
      </div>
      <div>
        <label htmlFor="email" className={ui.label}>
          {common.email}
        </label>
        <input id="email" name="email" type="email" required className={ui.input} />
      </div>
      <div>
        <label htmlFor="password" className={ui.label}>
          {common.password}
        </label>
        <input id="password" name="password" type="text" minLength={6} required className={ui.input} autoComplete="off" />
        <p className="mt-1 text-xs text-slate-500">{t.shareHint}</p>
        <label className="mt-2 flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" name="mustChange" defaultChecked className="mt-0.5 size-4 accent-indigo-600" />
          <span>{t.mustChange}</span>
        </label>
      </div>
      <div>
        <label htmlFor="role" className={ui.label}>
          {t.role}
        </label>
        <select id="role" name="role" className={ui.input} defaultValue="student">
          <option value="student">{common.roles.student}</option>
          {canCreateStaff && <option value="teacher">{common.roles.teacher}</option>}
          {canCreateStaff && <option value="admin">{common.roles.admin}</option>}
        </select>
      </div>
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {state.error}
        </p>
      )}
      {state.ok && <p className="text-sm text-emerald-700">{t.created}</p>}
      <button type="submit" disabled={pending} className={cx(ui.btn, ui.btnPrimary, "w-full")}>
        {pending ? t.creating : t.create}
      </button>
    </form>
  );
}

export function UserActions({ userId, name, texts }: { userId: number; name: string; texts: UserTexts }) {
  const { users: t, common } = texts;
  const [open, setOpen] = useState(false);
  const [deleting, startDelete] = useTransition();
  const [state, action, pending] = useActionState<UserFormState, FormData>(resetPassword, {});
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (open) {
    return (
      <form action={action} className="flex items-center justify-end gap-2">
        <input type="hidden" name="userId" value={userId} />
        <input
          ref={inputRef}
          name="password"
          type="text"
          minLength={6}
          required
          placeholder={t.newPassword}
          aria-label={fmt(t.newPasswordFor, { name })}
          className={cx(ui.input, "w-36 py-1.5")}
        />
        <button type="submit" disabled={pending} className={cx(ui.btn, ui.btnPrimary, "px-3 py-1.5 text-xs")}>
          {state.ok ? common.saved : common.save}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={cx(ui.btn, ui.btnGhost, "px-2 py-1.5 text-xs")}>
          {common.close}
        </button>
        {state.error && <span className="text-xs text-red-600">{state.error}</span>}
      </form>
    );
  }

  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={() => setOpen(true)} className={cx(ui.btn, ui.btnGhost, "px-2.5 py-1.5 text-xs")}>
        {t.resetPassword}
      </button>
      <button
        type="button"
        disabled={deleting}
        onClick={() => {
          if (confirm(fmt(t.deleteConfirm, { name }))) startDelete(() => deleteUser(userId));
        }}
        className={cx(ui.btn, "px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50")}
      >
        {common.delete}
      </button>
    </div>
  );
}
