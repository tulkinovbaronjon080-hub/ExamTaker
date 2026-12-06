import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ScoreCells } from "@/components/results";
import { cx, EmptyState, PageHeader, StatusBadge, ui } from "@/components/ui";
import { db } from "@/db";
import { attempts, tests, users } from "@/db/schema";
import { type Availability, availability } from "@/lib/exam-rules";
import { StartTestForm } from "./StartTestForm";
import { fmt } from "@/i18n";
import { dateFormatter, getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { formatPoints, generalTotal, isGeneral } from "@/lib/scoring";
import { countQuestions } from "@/lib/test-schema";

export const metadata: Metadata = { title: "My tests" };

const SECTION_STYLE = {
  listening: "bg-sky-50 text-sky-700",
  reading: "bg-emerald-50 text-emerald-700",
  grammar: "bg-rose-50 text-rose-700",
  vocabulary: "bg-teal-50 text-teal-700",
  writing: "bg-violet-50 text-violet-700",
  speaking: "bg-amber-50 text-amber-700",
} as const;

export default async function StudentDashboard() {
  const [user, m, formatDate] = await Promise.all([requireUser(), getMessages(), dateFormatter()]);
  const t = m.student;

  const [published, mine, [me]] = await Promise.all([
    db
      .select({
        id: tests.id,
        title: tests.title,
        description: tests.description,
        content: tests.content,
        maxAttempts: tests.maxAttempts,
        opensAt: tests.opensAt,
        closesAt: tests.closesAt,
        accessCode: tests.accessCode,
        groups: tests.groups,
      })
      .from(tests)
      .where(eq(tests.published, true))
      .orderBy(desc(tests.createdAt)),
    db
      .select({ attempt: attempts, testTitle: tests.title, content: tests.content })
      .from(attempts)
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .where(and(eq(attempts.userId, user.id)))
      .orderBy(desc(attempts.startedAt)),
    db.select({ groupName: users.groupName }).from(users).where(eq(users.id, user.id)),
  ]);

  const inProgress = new Map(mine.filter((m) => m.attempt.status === "in_progress").map((m) => [m.attempt.testId, m.attempt.id]));
  // Finished attempts per test that count towards its limit (a teacher may have allowed a retake).
  const used = new Map<number, number>();
  for (const { attempt: a } of mine) {
    if (a.status !== "in_progress" && !a.retakeAllowed) used.set(a.testId, (used.get(a.testId) ?? 0) + 1);
  }
  // Tests for this student's group; closed ones disappear unless an attempt is still running.
  // A test the student has used up disappears too, until a teacher allows another attempt.
  const available = published
    .map((test) => ({ test, rule: availability(test, me?.groupName ?? null, used.get(test.id) ?? 0) }))
    .filter(
      ({ test, rule }) =>
        rule.state !== "hidden" && rule.state !== "used_up" && (rule.state !== "closed" || inProgress.has(test.id)),
    );
  const blockedReason = (rule: Availability): string | null =>
    rule.state === "upcoming"
      ? fmt(t.opensAt, { time: formatDate(rule.opensAt) })
      : rule.state === "closed"
        ? t.closed
        : rule.state === "used_up"
          ? t.usedUp
          : null;
  const finished = mine.filter((m) => m.attempt.status !== "in_progress");
  const bands = finished
    .filter((m) => !isGeneral(m.content))
    .map((m) => m.attempt.overallBand ?? null)
    .filter((b): b is number => b != null);
  const showBand = bands.length > 0 || available.some(({ test }) => !isGeneral(test.content));
  // Latest result: "83 / 100" for a General English test, otherwise the overall band.
  const latest = finished[0];
  const latestResult = !latest
    ? "—"
    : isGeneral(latest.content)
      ? (() => {
          const { total, max } = generalTotal(latest.content, latest.attempt.feedback.points ?? {});
          return total != null ? `${formatPoints(total)} / ${formatPoints(max)}` : "—";
        })()
      : (latest.attempt.overallBand?.toFixed(1) ?? "—");

  return (
    <>
      <PageHeader
        title={fmt(t.hello, { name: user.name.split(" ")[0] })}
        description={t.description}
      />

      {/* The IELTS band only means something to students who take IELTS tests. */}
      <div className={cx("mb-10 grid grid-cols-2 gap-3 sm:gap-4", showBand && "sm:grid-cols-3")}>
        <Stat label={t.completed} value={String(finished.length)} />
        {showBand && <Stat label={t.bestBand} value={bands.length ? Math.max(...bands).toFixed(1) : "—"} />}
        <Stat label={t.latest} value={latestResult} />
      </div>

      <h2 className="mb-4 text-lg font-semibold text-slate-900">{t.available}</h2>
      {available.length === 0 ? (
        <EmptyState title={t.noTestsTitle} description={t.noTestsDesc} />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {available.map(({ test, rule }) => {
            const counts = countQuestions(test.content);
            const resumeId = inProgress.get(test.id);
            return (
              <article key={test.id} className={cx(ui.card, "flex flex-col p-6 transition hover:-translate-y-0.5 hover:shadow-md")}>
                <h3 className="font-semibold text-balance text-slate-900">{test.title}</h3>
                {test.description && <p className="mt-1 line-clamp-2 text-sm text-pretty text-slate-500">{test.description}</p>}
                <ul className="mt-4 flex flex-wrap gap-2">
                  {(["listening", "reading", "grammar", "vocabulary", "writing", "speaking"] as const).map((s) =>
                    test.content[s] ? (
                      <li key={s} className={cx("rounded-md px-2 py-1 text-xs font-medium", SECTION_STYLE[s])}>
                        {m.common.sections[s]} · {fmt(t.minutesShort, { n: test.content[s]!.durationMinutes })}
                        {s !== "writing" && ` · ${fmt(t.questionsShort, { n: counts[s] })}`}
                      </li>
                    ) : null,
                  )}
                </ul>
                {(test.closesAt || (rule.state === "open" && rule.max != null)) && (
                  <p className="mt-3 text-xs text-slate-500">
                    {test.closesAt && fmt(t.closesAt, { time: formatDate(test.closesAt) })}
                    {test.closesAt && rule.state === "open" && rule.max != null && " · "}
                    {rule.state === "open" && rule.max != null && fmt(t.attemptsLeft, { n: rule.max - rule.used })}
                  </p>
                )}
                <div className="mt-auto">
                  <StartTestForm
                    testId={test.id}
                    resume={resumeId != null}
                    needsCode={rule.state === "open" && rule.needsCode}
                    blocked={blockedReason(rule)}
                    t={{
                      start: t.start,
                      continue: t.continue,
                      starting: t.starting,
                      code: t.code,
                      codePlaceholder: t.codePlaceholder,
                    }}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}

      <h2 className="mt-12 mb-4 text-lg font-semibold text-slate-900">{t.myResults}</h2>
      {finished.length === 0 ? (
        <EmptyState title={t.noResultsTitle} description={t.noResultsDesc} />
      ) : (
        <div className={cx(ui.card, "overflow-x-auto")}>
          <table className="w-full">
            <thead className="border-b border-slate-100 bg-slate-50/70">
              <tr>
                <th className={ui.th}>{m.common.test}</th>
                <th className={ui.th}>{m.common.date}</th>
                <th className={cx(ui.th, "text-center")}>L</th>
                <th className={cx(ui.th, "text-center")}>R</th>
                <th className={cx(ui.th, "text-center")}>W</th>
                <th className={cx(ui.th, "text-center")}>S</th>
                <th className={cx(ui.th, "text-center")}>{m.common.overall}</th>
                <th className={ui.th}>{m.common.status}</th>
                <th className={ui.th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {finished.map(({ attempt: a, testTitle, content }) => (
                <tr key={a.id} className="hover:bg-slate-50/60">
                  <td className={cx(ui.td, "font-medium text-slate-900")}>{testTitle}</td>
                  <td className={cx(ui.td, "whitespace-nowrap text-slate-500")}>{formatDate(a.submittedAt)}</td>
                  <ScoreCells attempt={a} content={content} />
                  <td className={ui.td}>
                    <StatusBadge status={a.status} labels={m.common.statuses} />
                  </td>
                  <td className={cx(ui.td, "text-right")}>
                    <Link href={`/student/results/${a.id}`} className="font-medium text-indigo-600 hover:text-indigo-500">
                      {m.common.view}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={cx(ui.card, "p-4 sm:p-5")}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-3xl">{value}</p>
    </div>
  );
}
