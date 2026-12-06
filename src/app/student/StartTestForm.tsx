"use client";

import { useActionState } from "react";
import { startAttempt, type StartState } from "@/app/exam/actions";
import { cx, ui } from "@/components/ui";

/**
 * The Start / Continue button on a test card. Asks for the room code when the test has one,
 * and shows why a test can't be started (not open yet, attempts used up, wrong code).
 */
export function StartTestForm({
  testId,
  resume,
  needsCode,
  blocked,
  t,
}: {
  testId: number;
  resume: boolean;
  needsCode: boolean;
  /** Why the test can't be started now (the button is disabled); null when it can. */
  blocked: string | null;
  t: { start: string; continue: string; starting: string; code: string; codePlaceholder: string };
}) {
  const [state, action, pending] = useActionState<StartState, FormData>(startAttempt, {});
  return (
    <form action={action} className="mt-6 space-y-2 pt-2">
      <input type="hidden" name="testId" value={testId} />
      {needsCode && !resume && !blocked && (
        <div>
          <label htmlFor={`code-${testId}`} className={ui.label}>
            {t.code}
          </label>
          <input
            id={`code-${testId}`}
            name="code"
            required
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={t.codePlaceholder}
            className={cx(ui.input, "font-mono tracking-widest uppercase")}
          />
        </div>
      )}
      {blocked && !resume && <p className="text-sm text-slate-500">{blocked}</p>}
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending || (Boolean(blocked) && !resume)}
        className={cx(ui.btn, resume ? ui.btnSecondary : ui.btnPrimary, "w-full")}
      >
        {pending ? t.starting : resume ? t.continue : t.start}
      </button>
    </form>
  );
}
