import { sectionNames } from "@/i18n/sections";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AnswerReview, ScoreCards, SpeakingReview, WritingReview } from "@/components/results";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Icon } from "@/components/icons";
import { BackLink, cx, PageHeader, StatusBadge, ui } from "@/components/ui";
import { fmt } from "@/i18n";
import { dateFormatter, getLocale, getMessages } from "@/i18n/server";
import { aiGradingPending, scheduleAiGrading } from "@/lib/ai-grading";
import { loadAttemptWithTest } from "@/lib/attempts";
import { requireUser } from "@/lib/auth";
import { usesPoints, markSection } from "@/lib/scoring";
import { shownNumbers } from "@/lib/question-order";
import { QUESTION_SECTIONS } from "@/lib/test-schema";

export const metadata: Metadata = { title: "Results" };

/** Time for the AI marking that runs after the response is sent (see lib/ai-grading.ts). */
export const maxDuration = 120;

/** Submitted in the last half hour: the student has just finished and lands here from the exam. */
function justSubmitted(at: Date | null): boolean {
  return at != null && Date.now() - at.getTime() < 30 * 60_000;
}

export default async function ResultsPage({ params }: PageProps<"/student/results/[attemptId]">) {
  const [user, msg, formatDate] = await Promise.all([requireUser(), getMessages(), dateFormatter()]);
  const t = msg.results;
  const { attemptId } = await params;
  const row = await loadAttemptWithTest(Number(attemptId));
  if (!row || row.attempt.userId !== user.id) notFound();
  const { attempt, test } = row;
  const L = sectionNames(msg.common, test.content.format);
  if (attempt.status === "in_progress") redirect(`/exam/${attempt.id}`);

  const marked = QUESTION_SECTIONS.flatMap((s) => {
    const m = markSection(test.content, s, attempt.answers);
    return m ? [{ section: s, marked: m }] : [];
  });
  const fb = attempt.feedback;
  const general = usesPoints(test.content);
  // The section the student did best in, to end the test on what went well before the list of answers.
  const best = marked
    .map((m) => ({ section: m.section, c: m.marked.filter((q) => q.isCorrect).length, t: m.marked.length }))
    .filter((x) => x.t > 0 && x.c > 0)
    .sort((a, b) => b.c / b.t - a.c / a.t)[0];
  const fresh = justSubmitted(attempt.submittedAt);
  // General English with AI marking: starts (or retries) it if needed and shows the score when it is ready.
  await scheduleAiGrading(attempt, test.content, await getLocale());
  const aiPending = aiGradingPending(attempt, test.content);
  const byAi = fb.ai?.status === "done";

  return (
    <>
      <BackLink href="/student">{t.myTests}</BackLink>
      <PageHeader
        title={test.title}
        description={fmt(t.submittedOn, { date: formatDate(attempt.submittedAt) })}
        actions={<StatusBadge status={attempt.status} labels={msg.common.statuses} />}
      />
      {fresh && (
        <section className="mb-6 flex gap-4 rounded-2xl bg-emerald-50 p-5 ring-1 ring-emerald-200">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
            <Icon name="check" className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 className="font-semibold text-emerald-900">{t.doneTitle}</h2>
            <p className="mt-1 text-sm leading-relaxed text-emerald-900">{t.doneSaved}</p>
            {best && test.showAnswers && (
              <p className="mt-1 text-sm font-medium text-emerald-900">
                {fmt(t.strongest, { section: L[best.section], c: best.c, t: best.t })}
              </p>
            )}
          </div>
        </section>
      )}
      <ScoreCards attempt={attempt} content={test.content} />

      {aiPending && (
        <section role="status" className="mt-6 flex gap-4 rounded-2xl bg-indigo-50 p-5 ring-1 ring-indigo-200">
          <AutoRefresh seconds={10} />
          <Icon name="clock" className="mt-0.5 size-5 text-indigo-700" />
          <div className="min-w-0">
            <h2 className="font-semibold text-indigo-950">{t.aiCheckingTitle}</h2>
            <p className="mt-1 text-sm leading-relaxed text-indigo-900">{t.aiCheckingText}</p>
          </div>
        </section>
      )}

      {byAi && <p className="mt-6 rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900 ring-1 ring-indigo-200">{t.aiNote}</p>}

      {!aiPending && attempt.status === "submitted" && (test.content.writing || test.content.speaking) && (
        <p className="mt-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          {fmt(t.waiting, {
            skills: [test.content.writing && L.writing, test.content.speaking && L.speaking].filter(Boolean).join(", "),
            result: general ? t.totalScoreLower : t.overallBandLower,
          })}
        </p>
      )}

      {(fb.writingComment || fb.speakingComment) && (
        <section className={cx(ui.card, "mt-8 p-6")}>
          <h2 className="font-semibold text-slate-900">{byAi ? t.aiFeedback : t.teacherFeedback}</h2>
          {fb.writingComment && (
            <div className="mt-3">
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{L.writing}</p>
              <p className="mt-1 whitespace-pre-line text-slate-700">{fb.writingComment}</p>
            </div>
          )}
          {fb.speakingComment && (
            <div className="mt-4">
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{L.speaking}</p>
              <p className="mt-1 whitespace-pre-line text-slate-700">{fb.speakingComment}</p>
            </div>
          )}
        </section>
      )}

      <div className="mt-8 space-y-6">
        {test.showAnswers ? (
          <>
            {marked.map((m) => (
              <AnswerReview
                key={m.section}
                title={fmt(msg.attempt.answers, { section: L[m.section] })}
                marked={m.marked}
                seen={shownNumbers(test.content, m.section, attempt)}
              />
            ))}
          </>
        ) : (
          <p className="text-sm text-slate-500">{t.hidden}</p>
        )}
        <WritingReview content={test.content} attempt={attempt} showScores={attempt.status === "graded"} />
        <SpeakingReview content={test.content} attempt={attempt} />
      </div>
    </>
  );
}
