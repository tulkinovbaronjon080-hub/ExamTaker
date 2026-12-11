"use client";

import { useActionState } from "react";
import { type StartState, startAttempt } from "@/app/exam/actions";
import { Icon } from "@/components/icons";
import { cx, ui } from "@/components/ui";

/**
 * Staff take the test the way a student does (rules such as dates and codes do not apply to them).
 * Their attempts are left out of Live, Submissions, exports and statistics, so trying a test out
 * never shows up as a student result.
 */
export function PreviewButton({ testId, label, help, compact = false }: { testId: number; label: string; help: string; compact?: boolean }) {
  const [state, action, pending] = useActionState<StartState, FormData>(startAttempt, {});
  return (
    <form action={action} className="inline-flex flex-col items-start gap-1">
      <input type="hidden" name="testId" value={testId} />
      <button
        type="submit"
        disabled={pending}
        title={help}
        className={cx(ui.btn, compact ? cx(ui.btnGhost, "px-2.5 py-1.5 text-xs") : ui.btnSecondary)}
      >
        <Icon name="play" className="size-3.5" />
        {label}
      </button>
      {state.error && (
        <p role="alert" className="text-xs text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
