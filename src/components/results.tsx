import { sectionNames } from "@/i18n/sections";
import { Icon } from "@/components/icons";
import { aiGradingPending } from "@/lib/ai-grading";
import type { Attempt, CriteriaScores, SectionKey } from "@/db/schema";
import {
  countWords,
  formatPoints,
  generalSections,
  generalTotal,
  includedSkills,
  usesPoints,
  type MarkedQuestion,
  taskBand,
  markedRubric,
} from "@/lib/scoring";
import { asSeen } from "@/lib/question-order";
import type { TestContent } from "@/lib/test-schema";
import { fmt } from "@/i18n";
import { getMessages } from "@/i18n/server";
import { Band, cx, ui } from "./ui";

const LG_COLS: Record<number, string> = {
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-5",
  6: "lg:grid-cols-6",
};

/** Overall band plus one card per skill in this test (Writing/Speaking only when they were taken). */
export async function ScoreCards({ attempt, content }: { attempt: Attempt; content: TestContent }) {
  if (usesPoints(content)) return <PointCards attempt={attempt} content={content} />;
  const m = await getMessages();
  const t = m.results;
  const L = m.common.sections;
  const skills = includedSkills(content);
  const cards = [
    skills.listening && {
      label: L.listening,
      band: attempt.listeningBand,
      detail: fmt(t.correct, { raw: attempt.listeningRaw ?? 0, total: attempt.listeningTotal ?? 0 }),
    },
    skills.reading && {
      label: L.reading,
      band: attempt.readingBand,
      detail: fmt(t.correct, { raw: attempt.readingRaw ?? 0, total: attempt.readingTotal ?? 0 }),
    },
    skills.writing && {
      label: L.writing,
      band: attempt.writingBand,
      detail: attempt.writingBand == null ? t.awaitingTeacher : t.teacherGraded,
    },
    skills.speaking && {
      label: L.speaking,
      band: attempt.speakingBand,
      detail: attempt.speakingBand == null ? t.awaitingTeacher : t.teacherGraded,
    },
  ].filter((c) => c !== false);
  return (
    <div className={cx("grid gap-4 sm:grid-cols-2", LG_COLS[cards.length + 1])}>
      <div className="flex flex-col justify-between rounded-2xl bg-slate-950 p-5 text-white shadow-sm">
        <p className="text-sm font-medium text-slate-400">{t.overallBand}</p>
        <p className="mt-2 text-5xl font-bold tabular-nums">
          {attempt.overallBand != null ? attempt.overallBand.toFixed(1) : "—"}
        </p>
        <p className="mt-2 text-xs text-slate-400">
          {attempt.overallBand != null ? t.overallAvg : t.overallPending}
        </p>
      </div>
      {cards.map((c) => (
        <div key={c.label} className={cx(ui.card, "p-5")}>
          <p className="text-sm font-medium text-slate-500">{c.label}</p>
          <div className="mt-2">
            <Band value={c.band} size="lg" />
          </div>
          <p className="mt-2 text-xs text-slate-500">{c.detail}</p>
        </div>
      ))}
    </div>
  );
}

/** General English: total points plus one card per section ("18 / 20"). */
async function PointCards({ attempt, content }: { attempt: Attempt; content: TestContent }) {
  const m = await getMessages();
  const t = m.results;
  const SECTION_LABEL: Record<SectionKey, string> = sectionNames(m.common, content.format);
  const sections = generalSections(content);
  const points = attempt.feedback.points ?? {};
  const { total, max } = generalTotal(content, points);
  const pct = total != null && max > 0 ? Math.round((total / max) * 100) : null;
  return (
    <div className={cx("grid gap-4 sm:grid-cols-2", LG_COLS[Math.min(sections.length + 1, 6)] ?? "lg:grid-cols-6")}>
      <div className="flex flex-col justify-between rounded-2xl bg-slate-950 p-5 text-white shadow-sm">
        <p className="text-sm font-medium text-slate-400">{t.totalScore}</p>
        <p className="mt-2 text-4xl font-bold tabular-nums">
          {total != null ? formatPoints(total) : "—"}
          <span className="text-lg font-medium text-slate-400"> / {formatPoints(max)}</span>
        </p>
        <p className="mt-2 text-xs text-slate-400">{pct != null ? `${pct}%` : t.totalPending}</p>
      </div>
      {sections.map((s) => {
        const p = points[s.key];
        const teacher = s.key === "writing" || s.key === "speaking";
        return (
          <div key={s.key} className={cx(ui.card, "p-5")}>
            <p className="text-sm font-medium text-slate-500">{SECTION_LABEL[s.key]}</p>
            <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
              {p != null ? formatPoints(p) : "—"}
              <span className="text-sm font-medium text-slate-500"> / {formatPoints(s.max)}</span>
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {!teacher
                ? t.markedAuto
                : p != null
                  ? s.key === "writing" && attempt.feedback.ai?.status === "done"
                    ? t.aiMarked
                    : t.teacherMarked
                  : aiGradingPending(attempt, content)
                    ? t.aiChecking
                    : t.awaitingTeacher}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/** One line of scores for phones: "L 6.5 · R 7.0 · W — · S — · Overall —", or the points total. */
export async function ScoreStrip({ attempt, content }: { attempt: Attempt; content: TestContent }) {
  const m = await getMessages();
  const L = m.common.sections;
  const items = usesPoints(content)
    ? []
    : [
        content.listening && { k: L.listening, v: attempt.listeningBand },
        content.reading && { k: L.reading, v: attempt.readingBand },
        content.writing && { k: L.writing, v: attempt.writingBand },
        content.speaking && { k: L.speaking, v: attempt.speakingBand },
      ].filter((x): x is { k: string; v: number | null } => Boolean(x));
  return (
    <div className={cx(ui.card, "flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm")}>
      {items.map((x) => (
        <span key={x.k} className="text-slate-600">
          {x.k} <span className="font-semibold text-slate-900 tabular-nums">{x.v != null ? x.v.toFixed(1) : "—"}</span>
        </span>
      ))}
      <span className="ml-auto font-medium text-slate-900">
        {m.common.overall} <ResultCell attempt={attempt} content={content} />
      </span>
    </div>
  );
}

/** Short result for tables: "83 / 100" (General English) or the overall band. */
export function ResultCell({ attempt, content }: { attempt: Attempt; content: TestContent }) {
  if (!usesPoints(content)) return <Band value={attempt.overallBand} />;
  const { total, max } = generalTotal(content, attempt.feedback.points ?? {});
  return (
    <span className="font-semibold text-slate-900 tabular-nums">
      {total != null ? formatPoints(total) : "—"}
      <span className="font-normal text-slate-500"> / {formatPoints(max)}</span>
    </span>
  );
}

/** The L / R / W / S / Overall cells of a results table row. General English shows its total in "Overall". */
export async function ScoreCells({ attempt, content }: { attempt: Attempt; content: TestContent }) {
  if (usesPoints(content)) {
    const m = await getMessages();
    return (
      <>
        <td colSpan={4} className={cx(ui.td, "text-center text-xs text-slate-500")}>
          {m.common[content.format]}
        </td>
        <td className={cx(ui.td, "text-center whitespace-nowrap")}>
          <ResultCell attempt={attempt} content={content} />
        </td>
      </>
    );
  }
  return (
    <>
      {[attempt.listeningBand, attempt.readingBand, attempt.writingBand, attempt.speakingBand, attempt.overallBand].map(
        (b, i) => (
          <td key={i} className={cx(ui.td, "text-center")}>
            <Band value={b} />
          </td>
        ),
      )}
    </>
  );
}

/**
 * A section's answers. With `seen` (the questions were shuffled): students get the numbers and the order they saw,
 * staff the test's own, with the student's number beside it.
 */
export async function AnswerReview({
  title,
  marked: inTest,
  seen = null,
  staff = false,
}: {
  title: string;
  marked: MarkedQuestion[];
  seen?: Record<number, number> | null;
  staff?: boolean;
}) {
  const marked = seen && !staff ? asSeen(inTest, seen) : inTest;
  const msg = await getMessages();
  const t = msg.results;
  const correct = marked.filter((m) => m.isCorrect).length;
  return (
    <section className={cx(ui.card, "overflow-hidden")}>
      <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        <span className="text-sm text-slate-500">
          {fmt(t.correctOf, { c: correct, t: marked.length })}
        </span>
      </header>
      <div className="grid divide-y divide-slate-100 sm:grid-cols-2 sm:divide-y-0">
        {[marked.slice(0, Math.ceil(marked.length / 2)), marked.slice(Math.ceil(marked.length / 2))].map((col, ci) => (
          <table key={ci} className={cx("w-full", ci === 1 && "sm:border-l sm:border-slate-100")}>
            <thead className="bg-slate-50/70">
              <tr>
                <th className={cx(ui.th, "w-12")}>#</th>
                <th className={ui.th}>{t.colAnswer}</th>
                <th className={ui.th}>{t.colCorrect}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {col.map((m) => (
                <tr key={m.key}>
                  <td className={cx(ui.td, "font-semibold")}>
                    {m.n}
                    {staff && seen && <span className="block text-xs font-normal whitespace-nowrap text-slate-500">{fmt(t.seenAs, { n: seen[m.n] ?? m.n })}</span>}
                  </td>
                  <td className={ui.td}>
                    {/* Shape and words as well as colour: a tick or a cross, and "correct" / "incorrect" for screen readers. */}
                    <span className={cx("inline-flex items-center gap-1.5", m.isCorrect ? "text-emerald-700" : "text-red-700")}>
                      <Icon name={m.isCorrect ? "check" : "cross"} className="size-4" />
                      <span className="sr-only">{m.isCorrect ? t.markRight : t.markWrong}:</span>
                      {m.given || <em className="text-slate-500">{msg.common.blank}</em>}
                    </span>
                  </td>
                  <td className={cx(ui.td, "text-slate-500")}>{m.correct}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </section>
  );
}

/** Every speaking question with the candidate's recording, for the teacher (and the student afterwards). */
export async function SpeakingReview({ content, attempt }: { content: TestContent; attempt: Attempt }) {
  if (!content.speaking) return null;
  const t = (await getMessages()).results;
  const recorded = content.speaking.parts.flatMap((p) => p.questions).filter((q) => attempt.answers[`S${q.n}`]).length;
  const total = content.speaking.parts.reduce((s, p) => s + p.questions.length, 0);
  return (
    <section className={cx(ui.card, "overflow-hidden")}>
      <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <h2 className="font-semibold text-slate-900">{t.speakingRecordings}</h2>
        <span className="text-sm text-slate-500">
          {fmt(t.answeredOf, { r: recorded, t: total })}
        </span>
      </header>
      <div className="divide-y divide-slate-100">
        {content.speaking.parts.map((part, pi) => (
          <div key={pi} className="px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-700">{part.title || fmt(t.part, { n: pi + 1 })}</h3>
            <ol className="mt-3 space-y-4">
              {part.questions.map((q) => {
                const file = attempt.answers[`S${q.n}`];
                return (
                  <li key={q.n} className="flex gap-3">
                    <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold text-slate-600">
                      {q.n}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm whitespace-pre-line text-slate-700">{q.prompt}</p>
                      {file ? (
                        <audio controls preload="none" src={`/api/recordings/${file}`} className="mt-2 h-10 w-full max-w-md" />
                      ) : (
                        <p className="mt-1 text-sm text-slate-500 italic">{t.noRecording}</p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

const CRITERIA: (keyof CriteriaScores)[] = ["ta", "cc", "lr", "gra"];

export async function WritingReview({
  content,
  attempt,
  showScores,
}: {
  content: TestContent;
  attempt: Attempt;
  showScores: boolean;
}) {
  if (!content.writing) return null;
  const m = await getMessages();
  const t = m.results;
  return (
    <section className="space-y-4">
      {content.writing.tasks.map((task, i) => {
        const text = attempt.answers[`W${i + 1}`] ?? "";
        const words = countWords(text);
        const general = usesPoints(content);
        const scores = general ? undefined : i === 0 ? attempt.feedback.task1 : attempt.feedback.task2;
        const rubric = general ? markedRubric(content, attempt.feedback) : [];
        const rubricScores = attempt.feedback.writingRubric;
        const tooLong = task.maxWords != null && words > task.maxWords;
        return (
          <div key={i} className={cx(ui.card, "p-5")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-900">{content.format === "education" ? `${m.common.educationSections.writing} ${i + 1}` : fmt(t.writingTask, { n: i + 1 })}</h3>
              <span
                className={cx("text-sm font-medium", words < task.minWords || tooLong ? "text-amber-700" : "text-slate-500")}
              >
                {fmt(t.words, { n: words })} {words < task.minWords && fmt(t.below, { n: task.minWords })}
                {tooLong && fmt(t.above, { n: task.maxWords ?? 0 })}
              </span>
            </div>
            <details className="mt-2 text-sm text-slate-500">
              <summary className="cursor-pointer select-none hover:text-slate-800">{t.showTask}</summary>
              <p className="mt-2 whitespace-pre-line">{task.prompt}</p>
            </details>
            <div className="mt-3 max-h-96 overflow-y-auto rounded-xl bg-slate-50 p-4 text-[15px] leading-relaxed whitespace-pre-wrap text-slate-800">
              {text || <em className="text-slate-500">{t.noAnswer}</em>}
            </div>
            {showScores && scores && (
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {CRITERIA.map((k) => (
                  <div key={k} className="rounded-xl border border-slate-100 p-3">
                    <dt className="text-xs text-slate-500">{m.grade.criteria[k]}</dt>
                    <dd className="mt-1 text-lg font-bold">{scores[k]}</dd>
                  </div>
                ))}
                <div className="rounded-xl bg-indigo-50 p-3">
                  <dt className="text-xs text-indigo-600">{t.taskBand}</dt>
                  <dd className="mt-1 text-lg font-bold text-indigo-700">{taskBand(scores).toFixed(1)}</dd>
                </div>
              </dl>
            )}
            {showScores && general && i === 0 && rubricScores && (
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {rubric.map((c, ci) => (
                  <div key={c.name} className="rounded-xl border border-slate-100 p-3">
                    <dt className="text-xs text-slate-500">{c.name}</dt>
                    <dd className="mt-1 text-lg font-bold">
                      {rubricScores[ci] ?? "—"}
                      <span className="text-sm font-normal text-slate-500"> / {c.max}</span>
                    </dd>
                  </div>
                ))}
                <div className="rounded-xl bg-indigo-50 p-3">
                  <dt className="text-xs text-indigo-600">{sectionNames(m.common, content.format).writing}</dt>
                  <dd className="mt-1 text-lg font-bold text-indigo-700">
                    {formatPoints(rubricScores.reduce((s, x) => s + x, 0))}
                    <span className="text-sm font-normal"> / {rubric.reduce((s, c) => s + c.max, 0)}</span>
                  </dd>
                </div>
              </dl>
            )}
          </div>
        );
      })}
    </section>
  );
}
