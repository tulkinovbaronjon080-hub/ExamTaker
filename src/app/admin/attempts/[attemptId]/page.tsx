import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnswerReview, ScoreCards, SpeakingReview, WritingReview } from "@/components/results";
import { BackLink, PageHeader, StatusBadge } from "@/components/ui";
import { db } from "@/db";
import { users } from "@/db/schema";
import { fmt } from "@/i18n";
import { dateFormatter, getMessages } from "@/i18n/server";
import { loadAttemptWithTest } from "@/lib/attempts";
import { requireUser } from "@/lib/auth";
import { isGeneral, markSection, writingRubric } from "@/lib/scoring";
import { QUESTION_SECTIONS } from "@/lib/test-schema";
import { DeleteAttemptButton, GradeForm, RetakeButton } from "./GradeForm";

export const metadata: Metadata = { title: "Submission" };

export default async function AttemptPage({ params }: PageProps<"/admin/attempts/[attemptId]">) {
  const [, msg, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = msg.attempt;
  const { attemptId } = await params;
  const row = await loadAttemptWithTest(Number(attemptId));
  if (!row) notFound();
  const { attempt, test } = row;
  const [student] = await db.select({ name: users.name, login: users.login }).from(users).where(eq(users.id, attempt.userId));

  const marked = QUESTION_SECTIONS.flatMap((s) => {
    const m = markSection(test.content, s, attempt.answers);
    return m ? [{ section: s, marked: m }] : [];
  });
  const general = isGeneral(test.content);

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
            <DeleteAttemptButton attemptId={attempt.id} label={msg.common.delete} confirmText={t.deleteConfirm} />
          </>
        }
      />
      {((attempt.leftCount ?? 0) > 0 || attempt.retakeAllowed) && (
        <div className="mb-6 space-y-2">
          {(attempt.leftCount ?? 0) > 0 && (
            <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
              {fmt(t.leftPage, { n: attempt.leftCount ?? 0 })}
            </p>
          )}
          {attempt.retakeAllowed && (
            <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-800 ring-1 ring-indigo-200">{t.retakeGiven}</p>
          )}
        </div>
      )}
      <ScoreCards attempt={attempt} content={test.content} />

      <div className="mt-8 grid gap-8 xl:grid-cols-[1fr_24rem]">
        <div className="min-w-0 space-y-6">
          <WritingReview content={test.content} attempt={attempt} showScores={false} />
          <SpeakingReview content={test.content} attempt={attempt} />
          {marked.map((m) => (
            <AnswerReview key={m.section} title={fmt(t.answers, { section: msg.common.sections[m.section] })} marked={m.marked} />
          ))}
        </div>
        <div>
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
              attemptId={attempt.id}
              writingTasks={test.content.writing?.tasks.length ?? 0}
              hasSpeaking={Boolean(test.content.speaking)}
              feedback={attempt.feedback}
              speakingBand={attempt.speakingBand}
              rubric={general && test.content.writing ? writingRubric(test.content) : undefined}
              t={{ ...msg.grade, saving: msg.common.saving }}
            />
          )}
        </div>
      </div>
    </>
  );
}
