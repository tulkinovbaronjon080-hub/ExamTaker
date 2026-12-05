import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AnswerReview, ScoreCards, SpeakingReview, WritingReview } from "@/components/results";
import { BackLink, cx, PageHeader, StatusBadge, ui } from "@/components/ui";
import { fmt } from "@/i18n";
import { dateFormatter, getMessages } from "@/i18n/server";
import { loadAttemptWithTest } from "@/lib/attempts";
import { requireUser } from "@/lib/auth";
import { isGeneral, markSection } from "@/lib/scoring";
import { QUESTION_SECTIONS } from "@/lib/test-schema";

export const metadata: Metadata = { title: "Results" };

export default async function ResultsPage({ params }: PageProps<"/student/results/[attemptId]">) {
  const [user, msg, formatDate] = await Promise.all([requireUser(), getMessages(), dateFormatter()]);
  const t = msg.results;
  const L = msg.common.sections;
  const { attemptId } = await params;
  const row = await loadAttemptWithTest(Number(attemptId));
  if (!row || row.attempt.userId !== user.id) notFound();
  const { attempt, test } = row;
  if (attempt.status === "in_progress") redirect(`/exam/${attempt.id}`);

  const marked = QUESTION_SECTIONS.flatMap((s) => {
    const m = markSection(test.content, s, attempt.answers);
    return m ? [{ section: s, marked: m }] : [];
  });
  const fb = attempt.feedback;
  const general = isGeneral(test.content);

  return (
    <>
      <BackLink href="/student">{t.myTests}</BackLink>
      <PageHeader
        title={test.title}
        description={fmt(t.submittedOn, { date: formatDate(attempt.submittedAt) })}
        actions={<StatusBadge status={attempt.status} labels={msg.common.statuses} />}
      />
      <ScoreCards attempt={attempt} content={test.content} />

      {attempt.status === "submitted" && (test.content.writing || test.content.speaking) && (
        <p className="mt-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          {fmt(t.waiting, {
            skills: [test.content.writing && L.writing, test.content.speaking && L.speaking].filter(Boolean).join(", "),
            result: general ? t.totalScoreLower : t.overallBandLower,
          })}
        </p>
      )}

      {(fb.writingComment || fb.speakingComment) && (
        <section className={cx(ui.card, "mt-8 p-6")}>
          <h2 className="font-semibold text-slate-900">{t.teacherFeedback}</h2>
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
