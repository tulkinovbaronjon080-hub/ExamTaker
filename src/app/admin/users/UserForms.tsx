"use client";

import { TEMP_PASSWORD_MIN } from "@/lib/passwords";
import { useConfirm } from "@/components/ConfirmDialog";
import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from "react";
import { cx, ui } from "@/components/ui";
import type { Messages } from "@/i18n";
import { fmt } from "@/i18n/fmt";
import {
  createUser,
  deleteUser,
  importStudents,
  type ImportStudentsState,
  resetPassword,
  setUserGroup,
  setUserSubjects,
  type UserFormState,
} from "../actions";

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
        <label htmlFor="login" className={ui.label}>
          {t.loginLabel}
        </label>
        <input id="login" name="login" type="text" required autoCapitalize="none" spellCheck={false} className={ui.input} />
      </div>
      <div>
        <label htmlFor="password" className={ui.label}>
          {common.password}
        </label>
        {/* Optional: for a student, an empty password means "use the student ID". */}
        <input id="password" name="password" type="text" minLength={TEMP_PASSWORD_MIN} className={ui.input} autoComplete="off" />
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
      <div>
        <label htmlFor="group" className={ui.label}>
          {t.group} <span className="font-normal text-slate-500">{common.optional}</span>
        </label>
        <input id="group" name="group" list="group-list" maxLength={40} className={ui.input} placeholder={t.groupPlaceholder} />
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

/** Adds many students at once from a pasted list (two columns copied from Excel, or "ID, Name" lines). */
export function ImportStudentsForm({ texts }: { texts: UserTexts }) {
  const { users: t } = texts;
  const [state, action, pending] = useActionState<ImportStudentsState, FormData>(importStudents, {});
  const listRef = useRef<HTMLTextAreaElement>(null);
  // One password for the whole list (empty = each student's ID, changed at first sign-in).
  const [sharedPassword, setSharedPassword] = useState("");

  // Clear the list once it has been added, so it isn't submitted twice by accident.
  useEffect(() => {
    if (state.ok && listRef.current) listRef.current.value = "";
  }, [state]);

  return (
    <form action={action} className={cx(ui.card, "h-fit space-y-3 p-5")}>
      <h2 className="font-semibold text-slate-900">{t.bulkTitle}</h2>
      <p className="text-xs leading-relaxed text-slate-500">{t.bulkHelp}</p>
      <div>
        <label htmlFor="bulk-group" className={ui.label}>
          {t.group} <span className="font-normal text-slate-500">{texts.common.optional}</span>
        </label>
        <input id="bulk-group" name="group" list="group-list" maxLength={40} className={ui.input} placeholder={t.groupPlaceholder} />
        <p className="mt-1 text-xs text-slate-500">{t.bulkGroupHelp}</p>
      </div>
      <div>
        <label htmlFor="bulk-password" className={ui.label}>
          {t.bulkPassword} <span className="font-normal text-slate-500">{texts.common.optional}</span>
        </label>
        <input
          id="bulk-password"
          name="password"
          type="text"
          minLength={TEMP_PASSWORD_MIN}
          autoComplete="off"
          value={sharedPassword}
          onChange={(e) => setSharedPassword(e.target.value)}
          className={ui.input}
        />
        <p className="mt-1 text-xs text-slate-500">{t.bulkPasswordHelp}</p>
        {sharedPassword && (
          <label className="mt-2 flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" name="mustChange" defaultChecked className="mt-0.5 size-4 accent-indigo-600" />
            {t.bulkMustChange}
          </label>
        )}
      </div>
      <textarea
        ref={listRef}
        name="list"
        aria-label={t.bulkTitle}
        required
        rows={8}
        spellCheck={false}
        placeholder={t.bulkPlaceholder}
        className={cx(ui.input, "font-mono text-xs")}
      />
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {state.error}
        </p>
      )}
      {state.ok && (
        <div role="status" className="space-y-1 text-sm">
          <p className="text-emerald-700">{fmt(t.bulkCreated, { n: state.created ?? 0 })}</p>
          {!!state.existing?.length && (
            <p className="text-amber-700">
              {fmt(t.bulkExisting, { n: state.existing.length, ids: state.existing.join(", ") })}
            </p>
          )}
          {!!state.duplicates?.length && (
            <p className="text-amber-700">{fmt(t.bulkDuplicates, { ids: state.duplicates.join(", ") })}</p>
          )}
        </div>
      )}
      {!!state.unreadable?.length && (
        <p className="text-sm text-red-700">
          {fmt(t.bulkErrors, { lines: state.unreadable.map((e) => `${e.line}: “${e.text}”`).join("; ") })}
        </p>
      )}
      <button type="submit" disabled={pending} className={cx(ui.btn, ui.btnPrimary, "w-full")}>
        {pending ? t.bulkAdding : t.bulkSubmit}
      </button>
    </form>
  );
}

export function UserActions({
  userId,
  name,
  group,
  isStudent,
  canDelete,
  subjects,
  texts,
}: {
  userId: number;
  name: string;
  /** The student's current group (null = none). */
  group: string | null;
  isStudent: boolean;
  canDelete: boolean;
  /** A teacher's subjects, for admins to change (null = not shown). */
  subjects: { all: string[]; own: string[] } | null;
  texts: UserTexts;
}) {
  const { users: t, common } = texts;
  const [ticked, setTicked] = useState(subjects?.own ?? []);
  const [open, setOpen] = useState<false | "password" | "group" | "subjects">(false);
  const [deleting, startDelete] = useTransition();
  const [confirmUI, ask] = useConfirm();
  const [state, action, pending] = useActionState<UserFormState, FormData>(resetPassword, {});
  const [subjectState, subjectAction, subjectPending] = useActionState<UserFormState, FormData>(setUserSubjects, {});
  const [groupState, groupAction, groupPending] = useActionState<UserFormState, FormData>(setUserGroup, {});
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (open === "group") {
    return (
      <form action={groupAction} className="flex items-center justify-end gap-2">
        <input type="hidden" name="userId" value={userId} />
        <input
          ref={inputRef}
          name="group"
          list="group-list"
          maxLength={40}
          defaultValue={group ?? ""}
          placeholder={t.groupPlaceholder}
          aria-label={fmt(t.groupFor, { name })}
          className={cx(ui.input, "w-32 py-1.5")}
        />
        <button type="submit" disabled={groupPending} className={cx(ui.btn, ui.btnPrimary, "px-3 py-1.5 text-xs")}>
          {groupState.ok ? common.saved : common.save}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={cx(ui.btn, ui.btnGhost, "px-2 py-1.5 text-xs")}>
          {common.close}
        </button>
        {groupState.error && <span className="text-xs text-red-600">{groupState.error}</span>}
      </form>
    );
  }

  if (open === "subjects" && subjects) {
    return (
      <form
        // Not `action={…}`: React then resets the form, the boxes look empty and a second save would lift the limit.
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => subjectAction(data));
        }}
        className="ml-auto max-w-72 space-y-2 text-left"
      >
        <input type="hidden" name="userId" value={userId} />
        <fieldset>
          <legend className="text-sm font-medium text-slate-900">{fmt(t.subjectsFor, { name })}</legend>
          {[...new Set([...subjects.all, ...subjects.own])].map((s) => (
            <label key={s} className="mt-1.5 flex items-start gap-2 text-sm whitespace-normal text-slate-700">
              <input type="checkbox" name="subjects" value={s} checked={ticked.includes(s)} onChange={(e) => setTicked((x) => (e.target.checked ? [...x, s] : x.filter((y) => y !== s)))} className="mt-0.5 size-4 accent-indigo-600" />
              {s}
            </label>
          ))}
        </fieldset>
        <p className="text-xs whitespace-normal text-slate-600">{t.subjectsHelp}</p>
        <div className="flex items-center gap-2">
          <button type="submit" disabled={subjectPending} className={cx(ui.btn, ui.btnPrimary, "px-3 py-1.5 text-xs")}>
            {common.save}
          </button>
          <button type="button" onClick={() => setOpen(false)} className={cx(ui.btn, ui.btnGhost, "px-2 py-1.5 text-xs")}>
            {common.close}
          </button>
          {subjectState.ok && !subjectPending && <span role="status" className="text-xs text-emerald-700">{common.saved}</span>}
        </div>
        {subjectState.error && <p className="text-xs text-red-600">{subjectState.error}</p>}
      </form>
    );
  }

  if (open === "password") {
    return (
      <form action={action} className="flex items-center justify-end gap-2">
        <input type="hidden" name="userId" value={userId} />
        <input
          ref={inputRef}
          name="password"
          type="text"
          minLength={TEMP_PASSWORD_MIN}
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
      {isStudent && (
        <button type="button" onClick={() => setOpen("group")} className={cx(ui.btn, ui.btnGhost, "px-2.5 py-1.5 text-xs")}>
          {t.changeGroup}
        </button>
      )}
      {subjects && (
        <button type="button" onClick={() => setOpen("subjects")} className={cx(ui.btn, ui.btnGhost, "px-2.5 py-1.5 text-xs")}>
          {common.subject}
        </button>
      )}
      <button type="button" onClick={() => setOpen("password")} className={cx(ui.btn, ui.btnGhost, "px-2.5 py-1.5 text-xs")}>
        {t.resetPassword}
      </button>
      {canDelete && (
      <button
        type="button"
        disabled={deleting}
        onClick={async () => {
          if (await ask({ message: fmt(t.deleteConfirm, { name }), confirmLabel: common.delete, cancelLabel: common.cancel, danger: true })) {
            startDelete(() => deleteUser(userId));
          }
        }}
        className={cx(ui.btn, "px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50")}
      >
        {common.delete}
      </button>
      )}
      {confirmUI}
    </div>
  );
}
