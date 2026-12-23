import { sectionNames } from "@/i18n/sections";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnswerReview, ScoreCards, ScoreStrip, SpeakingReview, WritingReview } from "@/components/results";
import { BackLink, PageHeader, StatusBadge } from "@/components/ui";
import { db } from "@/db";
import { attemptPhotos, attempts, tests, users } from "@/db/schema";
import { fmt } from "@/i18n";
import { dateFormatter, getMessages } from "@/i18n/server";
import { loadAttemptWithTest } from "@/lib/attempts";
import { aiConfigured } from "@/lib/ai-grading";
import { aiJob, canAskAi } from "@/lib/ai-grading-core";
import { requireUser } from "@/lib/auth";
import { usesPoints, markSection, marksAreCurrent, writingRubric } from "@/lib/scoring";
import { shownNumbers } from "@/lib/question-order";
import { mayUseSubject } from "@/lib/subject-rules";
import { subjectScope } from "@/lib/subjects";
import { QUESTION_SECTIONS } from "@/lib/test-schema";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CAMERA_KINDS, warningCount } from "@/lib/camera-watch";
import { mailConfigured } from "@/lib/mailer";
import { canEmail } from "@/lib/result-email";
import { AiCheckButton } from "../AiCheckButton";
import { EmailButton } from "../EmailButton";
import { DeleteAttemptButton, GradeForm, RetakeButton } from "./GradeForm";

export const metadata: Metadata = { title: "Submission" };

/** Time for an email to go out (see EmailButton). */
export const maxDuration = 60;

export default async function AttemptPage({ params }: PageProps<"/admin/attempts/[attemptId]">) {
  const [me, msg, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = msg.attempt;
  const { attemptId } = await params;
  const row = await loadAttemptWithTest(Number(attemptId));
  if (!row || !mayUseSubject(me, row.test.subject)) notFound();
  const { attempt, test } = row;
  const [[student], [photo], [others]] = await Promise.all([
    db.select({ name: users.name, login: users.login, role: users.role }).from(users).where(eq(users.id, attempt.userId)),
    db.select({ takenAt: attemptPhotos.takenAt }).from(attemptPhotos).where(eq(attemptPhotos.attemptId, attempt.id)),
    db
      .select({ n: count() })
      .from(attempts)
      .innerJoin(users, eq(attempts.userId, users.id))
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .where(and(eq(attempts.status, "submitted"), ne(attempts.id, attempt.id), eq(users.role, "student"), isNull(tests.deletedAt), subjectScope(me))),
  ]);

  const marked = QUESTION_SECTIONS.flatMap((s) => {
    const m = markSection(test.content, s, attempt.answers);
    return m ? [{ section: s, marked: m }] : [];
  });
  const general = usesPoints(test.content);
  const aiQueued = aiConfigured() && aiJob(attempt, test.content) != null;
  const criteriaChanged = general && attempt.feedback.writingRubric != null && !marksAreCurrent(test.content, attempt.feedback);
  const askAi = aiConfigured() && canAskAi(attempt, test.content);

  return (
    <>
      <BackLink href="/admin/attempts">{msg.nav.submissions}</BackLink>
      <PageHeader
        title={student?.name ?? t.studentFallback}
        description={fmt(t.description, {
          test: test.title,
          email: student?.login ?? "",
          date: formatDate(attempt.submittedAt),
        })}
        actions={
          <>
            <StatusBadge status={attempt.status} labels={msg.common.statuses} />
            {attempt.status !== "in_progress" && (
              <RetakeButton
                attemptId={attempt.id}
                allowed={attempt.retakeAllowed ?? false}
                label={attempt.retakeAllowed ? t.retakeUndo : t.retakeAllow}
              />
            )}
            <DeleteAttemptButton attemptId={attempt.id} label={msg.common.delete} confirmText={t.deleteConfirm} cancelLabel={msg.common.cancel} />
          </>
        }
      />
      {((attempt.leftCount ?? 0) > 0 || attempt.retakeAllowed || attempt.cameraWarnings) && (
        <div className="mb-6 space-y-2">
          {(attempt.leftCount ?? 0) > 0 && (
            <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
              {fmt(t.leftPage, { n: attempt.leftCount ?? 0 })}
            </p>
          )}
          {warningCount(attempt.cameraWarnings) > 0 && (
            <div className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
              <p>
                {fmt(msg.cameraWatch.summary, {
                  list: CAMERA_KINDS.filter((k) => k !== "failed" && attempt.cameraWarnings?.[k])
                    .map((k) => `${msg.cameraWatch.kinds[k as Exclude<typeof k, "failed">]}: ${attempt.cameraWarnings![k]}`)
                    .join(", "),
                })}
              </p>
              <p className="mt-1 text-red-700">{msg.cameraWatch.mayBeWrong}</p>
            </div>
          )}
          {attempt.cameraWarnings?.failed && (
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">{msg.cameraWatch.failed}</p>
          )}
          {attempt.retakeAllowed && (
            <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-800 ring-1 ring-indigo-200">{t.retakeGiven}</p>
          )}
        </div>
      )}
      {photo && (
        <figure className="mb-6 flex flex-wrap items-end gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, served by our own route */}
          <img
            src={`/api/photos/${attempt.id}`}
            alt={fmt(msg.examPhoto.alt, { name: student?.name ?? t.studentFallback })}
            width={320}
            height={240}
            className="aspect-[4/3] w-60 rounded-xl bg-slate-100 object-cover ring-1 ring-slate-200"
          />
          <figcaption className="text-sm text-slate-600">{fmt(msg.examPhoto.takenAt, { date: formatDate(photo.takenAt) })}</figcaption>
        </figure>
      )}
      {/* Phones: one compact line of scores, so the essay and the marking form come first. */}
      <div className="sm:hidden">
        <ScoreStrip attempt={attempt} content={test.content} />
      </div>
      <div className="hidden sm:block">
        <ScoreCards attempt={attempt} content={test.content} />
      </div>

      {/* Order on narrow screens: what to mark, the form, then the auto-marked answers.
          Wide screens: the form sits in its own column beside both. */}
      <div className="mt-8 grid gap-8 xl:grid-cols-[1fr_24rem]">
        <div className="min-w-0 space-y-6 xl:col-start-1 xl:row-start-1">
          <WritingReview content={test.content} attempt={attempt} showScores={false} />
          <SpeakingReview content={test.content} attempt={attempt} />
        </div>
        <div className="min-w-0 space-y-6 xl:col-start-1 xl:row-start-2">
          {marked.map((m) => (
            <AnswerReview key={m.section} title={fmt(t.answers, { section: sectionNames(msg.common, test.content.format)[m.section] })} marked={m.marked} seen={shownNumbers(test.content, m.section, attempt)} staff />
          ))}
        </div>
        <div className="xl:col-start-2 xl:row-span-2 xl:row-start-1">
          {aiQueued && <AutoRefresh seconds={10} />}
          {attempt.status !== "in_progress" && (aiQueued || attempt.feedback.ai?.status === "done" || attempt.feedback.ai?.status === "failed") && (
            <p
              className={`mb-4 rounded-xl px-4 py-3 text-sm ring-1 ${
                attempt.feedback.ai?.status === "failed"
                  ? "bg-amber-50 text-amber-900 ring-amber-200"
                  : "bg-indigo-50 text-indigo-900 ring-indigo-200"
              }`}
            >
              {aiQueued ? t.aiPending : attempt.feedback.ai?.status === "done" ? t.aiGraded : t.aiFailed}
            </p>
          )}
          {criteriaChanged && (
            <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">{t.oldCriteria}</p>
          )}
          {askAi && (
            <AiCheckButton
              attemptIds={[attempt.id]}
              label={attempt.feedback.ai?.status === "done" ? t.aiCheckAgain : t.aiCheck}
              className="mb-4 w-full"
            />
          )}
          {mailConfigured() && student?.role === "student" && canEmail(attempt, test.content) && (
            <div className="mb-4 space-y-2">
              <EmailButton
                attemptIds={[attempt.id]}
                label={attempt.emailed ? msg.email.sendAgain : msg.email.sendOne}
                confirm={{
                  message: fmt(msg.email.confirmOne, { name: student.name }),
                  confirmLabel: msg.email.send,
                  cancelLabel: msg.common.cancel,
                }}
                t={msg.email}
                className="w-full"
              />
              {attempt.emailed && (
                <p className="text-xs text-slate-600">{fmt(msg.email.sentAt, { date: formatDate(new Date(attempt.emailed.at)) })}</p>
              )}
            </div>
          )}
          {attempt.status === "in_progress" ? (
            <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-800 ring-1 ring-indigo-200">
              {t.inProgress}
            </p>
          ) : !test.content.writing && !test.content.speaking ? (
            <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-200">
              {t.autoScored}
            </p>
          ) : (
            <GradeForm
              // Fresh fields when AI marks arrive while the page is open.
              version={attempt.gradedAt?.getTime() ?? "new"}
              attemptId={attempt.id}
              writingTasks={test.content.writing?.tasks.length ?? 0}
              hasSpeaking={Boolean(test.content.speaking)}
              // Scores given for other criteria would land on the wrong lines: start empty instead.
              feedback={criteriaChanged ? { ...attempt.feedback, writingRubric: undefined } : attempt.feedback}
              speakingBand={attempt.speakingBand}
              rubric={general && test.content.writing ? writingRubric(test.content) : undefined}
              waiting={others.n}
              t={{ ...msg.grade, saving: msg.common.saving }}
            />
          )}
        </div>
      </div>
    </>
  );
}
