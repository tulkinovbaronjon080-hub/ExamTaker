"use client";

import { useConfirm } from "@/components/ConfirmDialog";
import { startTransition, useActionState, useState, useTransition } from "react";
import { cx, ui } from "@/components/ui";
import type { AttemptFeedback, CriteriaScores } from "@/db/schema";
import type { Messages } from "@/i18n";
import { fmt } from "@/i18n/fmt";
import { taskBand, writingBand } from "@/lib/scoring";
import { allowRetake, deleteAttempt, gradeAttempt, type GradeState } from "../../actions";

const CRITERIA: (keyof CriteriaScores)[] = ["ta", "cc", "lr", "gra"];

/** Interface texts: messages.grade plus the shared "Saving…". */
type Texts = Messages["grade"] & { saving: string };

/** The save action's state, action and pending flag (from useActionState). */
type Form = [GradeState, (data: FormData) => void, boolean];

type Partial4 = Partial<Record<keyof CriteriaScores, number>>;
const complete = (s: Partial4): s is CriteriaScores => CRITERIA.every((k) => s[k] != null);

export function GradeForm({
  attemptId,
  writingTasks,
  hasSpeaking,
  feedback,
  speakingBand,
  rubric,
  waiting,
  version,
  t,
}: {
  attemptId: number;
  /** Changes when the saved marks change (a teacher saved, AI marks arrived): the fields start again from them. */
  version: number | string;
  /** Other submissions waiting for grading (for "Save and grade next"). */
  waiting: number;
  writingTasks: number;
  /** The test has a Speaking section recorded on the computer. */
  hasSpeaking: boolean;
  feedback: AttemptFeedback;
  speakingBand: number | null;
  /** General English: writing is marked with these criteria (points) instead of IELTS bands. */
  rubric?: { name: string; max: number }[];
  t: Texts;
}) {
  // Saving lives out here, outside the form that is rebuilt for each version, so "Marks saved" stays after a save.
  const form = useActionState<GradeState, FormData>(gradeAttempt, {});
  if (rubric) {
    return <PointsGradeForm key={version} form={form} attemptId={attemptId} rubric={rubric} feedback={feedback} waiting={waiting} t={t} />;
  }
  return (
    <BandGradeForm
      key={version}
      form={form}
      attemptId={attemptId}
      waiting={waiting}
      writingTasks={writingTasks}
      hasSpeaking={hasSpeaking}
      feedback={feedback}
      speakingBand={speakingBand}
      t={t}
    />
  );
}

/** General English writing: one score per criterion, e.g. Task Achievement 4 / 5. */
function PointsGradeForm({
  form,
  attemptId,
  rubric,
  feedback,
  waiting,
  t,
}: {
  form: Form;
  attemptId: number;
  waiting: number;
  rubric: { name: string; max: number }[];
  feedback: AttemptFeedback;
  t: Texts;
}) {
  const [state, action, pending] = form;
  const [scores, setScores] = useState<(number | undefined)[]>(() => rubric.map((_, i) => feedback.writingRubric?.[i]));
  const [comment, setComment] = useState(feedback.writingComment ?? "");
  const done = scores.every((s) => s != null);
  const total = scores.reduce<number>((s, x) => s + (x ?? 0), 0);
  const max = rubric.reduce((s, c) => s + c.max, 0);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // The clicked button travels with the form ("next" = save and open the next submission).
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => action(data));
      }}
      className={cx(ui.card, "sticky top-24 space-y-5 p-5")}
    >
      <input type="hidden" name="attemptId" value={attemptId} />
      <h2 className="font-semibold text-slate-900">{t.markWriting}</h2>
      <div className="space-y-2">
        {rubric.map((c, i) => (
          <label key={c.name} className="flex items-center justify-between gap-3 text-sm text-slate-600">
            <span>{c.name}</span>
            <span className="flex items-center gap-1.5">
              <select
                name={`wr_${i}`}
                value={scores[i] ?? ""}
                onChange={(e) =>
                  setScores((s) => s.map((x, j) => (j === i ? (e.target.value === "" ? undefined : Number(e.target.value)) : x)))
                }
                className={cx(ui.input, "w-20 py-1.5")}
              >
                <option value="">–</option>
                {Array.from({ length: c.max * 2 + 1 }, (_, k) => c.max - k * 0.5).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
              <span className="w-8 text-slate-500">/ {c.max}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="flex items-center justify-between rounded-xl bg-indigo-50 px-4 py-3">
        <span className="text-sm font-medium text-indigo-800">{t.writing}</span>
        <span className="text-2xl font-bold text-indigo-700 tabular-nums">
          {done ? total : "—"}
          <span className="text-base font-medium"> / {max}</span>
        </span>
      </div>
      <div>
        <label htmlFor="writingComment" className={ui.label}>
          {t.feedbackForStudent}
        </label>
        <textarea
          id="writingComment"
          name="writingComment"
          rows={4}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className={ui.input}
          placeholder={t.feedbackPlaceholder}
        />
      </div>
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {state.error}
        </p>
      )}
      {state.ok && <p className="text-sm text-emerald-700">{t.marksSaved}</p>}
      <SaveButtons pending={pending} waiting={waiting} save={t.saveMarks} t={t} />
    </form>
  );
}

function BandGradeForm({
  form,
  attemptId,
  waiting,
  writingTasks,
  hasSpeaking,
  feedback,
  speakingBand,
  t,
}: {
  form: Form;
  attemptId: number;
  waiting: number;
  writingTasks: number;
  hasSpeaking: boolean;
  feedback: AttemptFeedback;
  speakingBand: number | null;
  t: Texts;
}) {
  const [state, action, pending] = form;
  const [t1, setT1] = useState<Partial4>(feedback.task1 ?? {});
  const [t2, setT2] = useState<Partial4>(feedback.task2 ?? {});
  const [speaking, setSpeaking] = useState(speakingBand?.toString() ?? "");
  const [writingComment, setWritingComment] = useState(feedback.writingComment ?? "");
  const [speakingComment, setSpeakingComment] = useState(feedback.speakingComment ?? "");

  const tasks = [
    { prefix: "t1", label: fmt(t.writingTask, { n: 1 }), scores: t1, set: setT1 },
    { prefix: "t2", label: fmt(t.writingTask, { n: 2 }), scores: t2, set: setT2 },
  ].slice(0, writingTasks);

  const preview = writingBand(complete(t1) ? t1 : undefined, complete(t2) ? t2 : undefined);

  return (
    <form
      onSubmit={(e) => {
        // Dispatch manually: a plain form action makes React reset the form afterwards,
        // which visually clears controlled <select> fields.
        e.preventDefault();
        // The clicked button travels with the form ("next" = save and open the next submission).
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => action(data));
      }}
      className={cx(ui.card, "sticky top-24 space-y-6 p-5")}
    >
      <input type="hidden" name="attemptId" value={attemptId} />
      <h2 className="font-semibold text-slate-900">{t.grade}</h2>

      {tasks.map((task) => (
        <fieldset key={task.prefix}>
          <legend className="mb-2 flex w-full items-center justify-between text-sm font-semibold text-slate-800">
            <span>{task.label}</span>
            <span className="text-indigo-600">{complete(task.scores) ? taskBand(task.scores).toFixed(1) : "—"}</span>
          </legend>
          <div className="space-y-2">
            {CRITERIA.map((k) => (
              <label key={k} className="flex items-center justify-between gap-3 text-sm text-slate-600">
                <span>{t.criteria[k]}</span>
                <select
                  name={`${task.prefix}_${k}`}
                  value={task.scores[k] ?? ""}
                  onChange={(e) =>
                    task.set({ ...task.scores, [k]: e.target.value === "" ? undefined : Number(e.target.value) })
                  }
                  className={cx(ui.input, "w-20 py-1.5")}
                >
                  <option value="">–</option>
                  {Array.from({ length: 10 }, (_, i) => 9 - i).map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      {writingTasks > 0 && (
        <>
          <div className="flex items-center justify-between rounded-xl bg-indigo-50 px-4 py-3">
            <span className="text-sm font-medium text-indigo-800">{t.writingBand}</span>
            <span className="text-2xl font-bold text-indigo-700 tabular-nums">{preview?.toFixed(1) ?? "—"}</span>
          </div>
          <div>
            <label htmlFor="writingComment" className={ui.label}>
              {t.writingFeedback}
            </label>
            <textarea
              id="writingComment"
              name="writingComment"
              rows={4}
              value={writingComment}
              onChange={(e) => setWritingComment(e.target.value)}
              className={ui.input}
              placeholder={t.feedbackPlaceholder}
            />
          </div>
        </>
      )}

      {hasSpeaking && (
        <div className={cx(writingTasks > 0 && "border-t border-slate-100 pt-5")}>
          <label htmlFor="speaking" className={ui.label}>
            {t.speakingBand} <span className="font-normal text-slate-500">{t.fromRecordings}</span>
          </label>
          <select
            id="speaking"
            name="speaking"
            value={speaking}
            onChange={(e) => setSpeaking(e.target.value)}
            className={ui.input}
          >
            <option value="">{t.chooseBand}</option>
            {Array.from({ length: 19 }, (_, i) => 9 - i * 0.5).map((b) => (
              <option key={b} value={b}>
                {b.toFixed(1)}
              </option>
            ))}
          </select>
          <textarea
            name="speakingComment"
            rows={3}
            value={speakingComment}
            onChange={(e) => setSpeakingComment(e.target.value)}
            className={cx(ui.input, "mt-2")}
            placeholder={t.speakingFeedback}
            aria-label={t.speakingFeedbackAria}
          />
        </div>
      )}

      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {state.error}
        </p>
      )}
      {state.ok && <p className="text-sm text-emerald-700">{t.gradesSaved}</p>}
      <SaveButtons pending={pending} waiting={waiting} save={t.saveGrades} t={t} />
    </form>
  );
}

/** Save, or save and go straight to the next submission waiting for grading (the usual case). */
function SaveButtons({ pending, waiting, save, t }: { pending: boolean; waiting: number; save: string; t: Texts }) {
  if (waiting === 0) {
    return (
      <button type="submit" disabled={pending} className={cx(ui.btn, ui.btnPrimary, "w-full")}>
        {pending ? t.saving : save}
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <button type="submit" name="next" value="1" disabled={pending} className={cx(ui.btn, ui.btnPrimary, "w-full flex-col gap-0 py-2.5")}>
        <span>{pending ? t.saving : t.saveNext}</span>
        {!pending && <span className="text-xs font-normal text-indigo-100">{fmt(t.moreWaiting, { n: waiting })}</span>}
      </button>
      <button type="submit" disabled={pending} className={cx(ui.btn, ui.btnSecondary, "w-full")}>
        {save}
      </button>
    </div>
  );
}

/** Let the student take the test once more (this attempt stops counting towards the limit), or undo that. */
export function RetakeButton({ attemptId, allowed, label }: { attemptId: number; allowed: boolean; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-pressed={allowed}
      onClick={() => start(() => allowRetake(attemptId, !allowed))}
      className={cx(ui.btn, ui.btnSecondary, "px-3 py-1.5 text-xs")}
    >
      {label}
    </button>
  );
}

export function DeleteAttemptButton({
  attemptId,
  label,
  confirmText,
  cancelLabel,
}: {
  attemptId: number;
  label: string;
  confirmText: string;
  cancelLabel: string;
}) {
  const [pending, start] = useTransition();
  const [confirmUI, ask] = useConfirm();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          if (await ask({ message: confirmText, confirmLabel: label, cancelLabel, danger: true })) {
            start(() => deleteAttempt(attemptId));
          }
        }}
        className={cx(ui.btn, ui.btnDanger, "px-3 py-1.5 text-xs")}
      >
        {label}
      </button>
      {confirmUI}
    </>
  );
}
