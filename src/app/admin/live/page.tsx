import { sectionNames } from "@/i18n/sections";
import { and, asc, desc, eq, gte, ne, type SQL, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Icon } from "@/components/icons";
import { cx, EmptyState, PageHeader, ui } from "@/components/ui";
import type { TestContent } from "@/lib/test-schema";
import { ClassroomPlayer } from "./ClassroomPlayer";
import { CloseButton } from "./CloseButton";
import { db } from "@/db";
import { attempts, tests, users } from "@/db/schema";
import { fmt } from "@/i18n";
import { dateFormatter, getLocale, getMessages } from "@/i18n/server";
import { sweepAiGrading } from "@/lib/ai-grading";
import { availableSections, closeExpiredAttempts, neverBegun, otherAttempts, sectionDeadline, serverNow } from "@/lib/attempts";
import { requireUser } from "@/lib/auth";
import { warningCount } from "@/lib/camera-watch";
import { hasStalled } from "@/lib/exam-rules";
import { studentGroups } from "@/lib/groups";
import { subjectScope } from "@/lib/subjects";
import { SubjectSelect, TestOptions } from "@/components/TestFilter";
import { dayIn, startOfDay } from "@/lib/time";

export const metadata: Metadata = { title: "Live" };

/** Time for the AI marking that runs after the response is sent (see lib/ai-grading.ts). */
export const maxDuration = 120;

/** No answer saved for this long while a section runs: the student may have lost the connection. */
const QUIET_MS = 3 * 60_000;

/** Recordings of a classroom-mode listening section (played by the teacher), or none. */
function classroomAudio(content: TestContent): string[] {
  const l = content.listening;
  if (!l?.classroomMode) return [];
  return [l.audioUrl, ...l.parts.map((p) => p.audioUrl)].filter((u): u is string => typeof u === "string" && u.length > 0);
}

function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Who is taking a test right now: section, time left, when their answers were last saved and how
 * often they left the exam page. Refreshes itself every 15 seconds.
 */
export default async function LivePage({ searchParams }: PageProps<"/admin/live">) {
  const [me, m, formatDate] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), dateFormatter()]);
  const t = m.live;
  // Students who left when their time ran out are submitted now, not shown as still taking the test.
  await closeExpiredAttempts();
  await sweepAiGrading(await getLocale());
  const sp = await searchParams;
  const testId = Number(sp.test) || null;
  const subject = typeof sp.subject === "string" && sp.subject ? sp.subject : null;
  const scope = and(subjectScope(me), subject ? eq(tests.subject, subject) : undefined);
  const group = typeof sp.group === "string" && sp.group ? sp.group : null;

  // Students only: a teacher trying the test out is not someone to watch.
  const where: SQL[] = [eq(attempts.status, "in_progress"), eq(users.role, "student"), isNull(tests.deletedAt)];
  if (scope) where.push(scope);
  if (testId) where.push(eq(attempts.testId, testId));
  if (group) where.push(eq(users.groupName, group));
  const [y, mo, d] = dayIn(new Date()).split("-").map(Number);
  const finishedWhere: SQL[] = [
    ne(attempts.status, "in_progress"),
    gte(attempts.submittedAt, startOfDay(y, mo, d)),
    eq(users.role, "student"),
  ];
  if (scope) finishedWhere.push(scope);
  if (testId) finishedWhere.push(eq(attempts.testId, testId));
  if (group) finishedWhere.push(eq(users.groupName, group));

  const [inProgress, finished, testList, groups] = await Promise.all([
    db
      .select({ attempt: attempts, content: tests.content, testTitle: tests.title, subject: tests.subject, cameraWatch: tests.cameraWatch, name: users.name, login: users.login, group: users.groupName })
      .from(attempts)
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .innerJoin(users, eq(attempts.userId, users.id))
      .where(and(...where))
      .orderBy(asc(users.groupName), asc(users.name)),
    db
      .select({ id: attempts.id })
      .from(attempts)
      .innerJoin(tests, eq(attempts.testId, tests.id))
      .innerJoin(users, eq(attempts.userId, users.id))
      .where(and(...finishedWhere)),
    db.select({ id: tests.id, title: tests.title, subject: tests.subject }).from(tests).where(and(eq(tests.published, true), subjectScope(me))).orderBy(desc(tests.createdAt)),
    studentGroups(),
  ]);
  const now = serverNow();
  // Students who stopped on an instructions screen and left are not taking the test: they get their own list.
  const stalled = inProgress.filter((r) => hasStalled(r.attempt, now));
  const rows = inProgress.filter((r) => !hasStalled(r.attempt, now));
  // Did they hand in another version instead? Then the unfinished one can go.
  const others = Map.groupBy(await otherAttempts(stalled.map((r) => ({ ...r.attempt, subject: r.subject }))), (o) => o.userId);

  // Classroom listening: the player for the chosen test (or the only test being taken), so the
  // teacher runs the room from this page instead of the test's edit form.
  const runningTests = [...new Set(rows.map((r) => r.attempt.testId))];
  const playerTestId = testId ?? (runningTests.length === 1 ? runningTests[0] : null);
  const playerRow = rows.find((r) => r.attempt.testId === playerTestId);
  const playerTest =
    playerRow != null
      ? { title: playerRow.testTitle, content: playerRow.content }
      : playerTestId != null
        ? (await db.select({ title: tests.title, content: tests.content }).from(tests).where(and(eq(tests.id, playerTestId), subjectScope(me))))[0]
        : undefined;
  const playerUrls = playerTest ? classroomAudio(playerTest.content) : [];
  const inListening = rows.filter((r) => r.attempt.testId === playerTestId && r.attempt.currentSection === "listening");
  const waiting = inListening.filter((r) => sectionDeadline(r.attempt, r.content) == null).length;

  return (
    <>
      <AutoRefresh seconds={15} />
      <PageHeader title={t.title} description={t.description} />

      <form method="get" className={cx(ui.card, "mb-5 flex flex-wrap items-end gap-3 p-4")}>
        <SubjectSelect id="l-subject" list={testList} value={subject} label={m.common.subject} all={m.common.allSubjects} />
        <div className="min-w-56 flex-1">
          <label htmlFor="l-test" className={ui.label}>
            {m.common.test}
          </label>
          <select id="l-test" name="test" defaultValue={testId ?? ""} className={ui.input}>
            <option value="">{t.allTests}</option>
            <TestOptions list={testList} />
          </select>
        </div>
        {groups.length > 0 && (
          <div className="min-w-36">
            <label htmlFor="l-group" className={ui.label}>
              {m.submissions.group}
            </label>
            <select id="l-group" name="group" defaultValue={group ?? ""} className={ui.input}>
              <option value="">{m.submissions.allGroups}</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        )}
        <button type="submit" className={cx(ui.btn, ui.btnPrimary)}>
          {m.submissions.show}
        </button>
      </form>

      {playerTest && playerUrls.length > 0 && (
        <ClassroomPlayer
          key={playerTestId}
          title={playerTest.title}
          urls={playerUrls}
          status={fmt(t.classroomStatus, { w: waiting, s: inListening.length - waiting })}
          t={{ classroomAudio: t.classroomAudio, classroomHelp: t.classroomHelp, recording: t.recording }}
        />
      )}

      <div className="mb-5 flex flex-wrap gap-3 text-sm">
        <span className="rounded-full bg-indigo-50 px-3.5 py-1.5 font-medium text-indigo-700 ring-1 ring-indigo-200">
          {fmt(t.taking, { n: rows.length })}
        </span>
        <span className="rounded-full bg-emerald-50 px-3.5 py-1.5 font-medium text-emerald-700 ring-1 ring-emerald-200">
          {fmt(t.finishedToday, { n: finished.length })}
        </span>
      </div>

      {rows.length === 0 ? (
        <EmptyState title={t.emptyTitle} description={t.emptyDesc} />
      ) : (
        <>
        {/* Phones: time left, quiet and left-page flags stay in view instead of off the right edge. */}
        <ul className="space-y-2 sm:hidden">
          {rows.map(({ attempt: a, content, name, group: g }) => {
            const order = availableSections(content);
            const deadline = sectionDeadline(a, content);
            const left = deadline == null ? null : deadline - now;
            const seen = a.lastSeenAt?.getTime() ?? a.sectionStartedAt?.getTime() ?? null;
            const quiet = left != null && left > 0 && seen != null && now - seen > QUIET_MS;
            return (
              <li key={a.id}>
                <Link
                  href={`/admin/attempts/${a.id}`}
                  className={cx(ui.card, "block p-4 hover:bg-slate-50", quiet && "border-amber-300 bg-amber-50")}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-slate-900">{name}</span>
                      <span className="mt-0.5 block text-xs text-slate-600">
                        {a.currentSection
                          ? `${sectionNames(m.common, content.format)[a.currentSection]} · ${order.indexOf(a.currentSection) + 1}/${order.length}`
                          : "—"}
                        {g && ` · ${g}`}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">
                      {left == null ? (
                        <span className="font-sans text-xs font-normal text-slate-600">{t.instructions}</span>
                      ) : left > 0 ? (
                        <span className={left < 5 * 60_000 ? "text-amber-800" : "text-slate-900"}>{clock(left)}</span>
                      ) : (
                        <span className="font-sans text-xs font-normal text-slate-600">{t.timeOver}</span>
                      )}
                    </span>
                  </span>
                  {(quiet || (a.leftCount ?? 0) > 0 || warningCount(a.cameraWarnings) > 0) && (
                    <span className="mt-2 flex flex-wrap gap-2 text-xs">
                      {quiet && seen != null && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                          <Icon name="alert" className="size-3.5" />
                          {fmt(t.quietBadge, { n: Math.round((now - seen) / 60_000) })}
                        </span>
                      )}
                      {(a.leftCount ?? 0) > 0 && (
                        <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-800 ring-1 ring-red-200">
                          {t.leftPage}: {a.leftCount}
                        </span>
                      )}
                      {warningCount(a.cameraWarnings) > 0 && (
                        <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-800 ring-1 ring-red-200">
                          {t.camera}: {warningCount(a.cameraWarnings)}
                        </span>
                      )}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className={cx(ui.card, "hidden overflow-x-auto sm:block")}>
          <table className="w-full">
            <thead className="border-b border-slate-100 bg-slate-50/70">
              <tr>
                <th className={ui.th}>{m.common.student}</th>
                <th className={ui.th}>{m.common.test}</th>
                <th className={ui.th}>{t.section}</th>
                <th className={cx(ui.th, "text-right")}>{t.timeLeft}</th>
                <th className={ui.th}>{t.lastSaved}</th>
                <th className={cx(ui.th, "text-center")}>{t.leftPage}</th>
                <th className={cx(ui.th, "text-center")}>{t.camera}</th>
                <th className={ui.th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ attempt: a, content, testTitle, cameraWatch, name, login, group: g }) => {
                const order = availableSections(content);
                const deadline = sectionDeadline(a, content);
                const left = deadline == null ? null : deadline - now;
                const seen = a.lastSeenAt?.getTime() ?? a.sectionStartedAt?.getTime() ?? null;
                const quiet = left != null && left > 0 && seen != null && now - seen > QUIET_MS;
                return (
                  <tr key={a.id} className={cx("hover:bg-slate-50/60", quiet && "bg-amber-50")}>
                    <td className={ui.td}>
                      <p className="font-medium text-slate-900">{name}</p>
                      <p className="text-xs text-slate-500">
                        {login}
                        {g && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{g}</span>}
                      </p>
                    </td>
                    <td className={ui.td}>{testTitle}</td>
                    <td className={cx(ui.td, "whitespace-nowrap")}>
                      {a.currentSection ? sectionNames(m.common, content.format)[a.currentSection] : "—"}
                      {a.currentSection && (
                        <span className="text-slate-500">
                          {" "}
                          · {order.indexOf(a.currentSection) + 1}/{order.length}
                        </span>
                      )}
                    </td>
                    <td className={cx(ui.td, "text-right font-mono tabular-nums whitespace-nowrap")}>
                      {left == null ? (
                        <span className="font-sans text-slate-500">{t.instructions}</span>
                      ) : left > 0 ? (
                        <span className={left < 5 * 60_000 ? "text-amber-700" : "text-slate-900"}>{clock(left)}</span>
                      ) : (
                        <span className="font-sans text-slate-500">{t.timeOver}</span>
                      )}
                    </td>
                    <td className={cx(ui.td, "whitespace-nowrap text-sm text-slate-600")}>
                      {/* A quiet student is said in words, not only by the row's tint. */}
                      {quiet && seen != null ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 ring-1 ring-amber-300">
                          <Icon name="alert" className="size-3.5" />
                          {fmt(t.quietBadge, { n: Math.round((now - seen) / 60_000) })}
                        </span>
                      ) : seen == null ? (
                        "—"
                      ) : now - seen < 60_000 ? (
                        fmt(t.secondsAgo, { n: Math.max(0, Math.round((now - seen) / 1000)) })
                      ) : (
                        fmt(t.minutesAgo, { n: Math.round((now - seen) / 60_000) })
                      )}
                    </td>
                    <td className={cx(ui.td, "text-center tabular-nums", (a.leftCount ?? 0) > 0 && "font-semibold text-red-700")}>
                      {a.leftCount ?? 0}
                    </td>
                    <td className={cx(ui.td, "text-center tabular-nums")}>
                      {warningCount(a.cameraWarnings) > 0 ? (
                        <span className="font-semibold text-red-700">{warningCount(a.cameraWarnings)}</span>
                      ) : a.cameraWarnings?.failed ? (
                        // Not a clean 0: nothing is being watched.
                        <span className="text-xs font-semibold text-amber-800">{t.cameraFailed}</span>
                      ) : cameraWatch ? (
                        0
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={cx(ui.td, "text-right")}>
                      <Link href={`/admin/attempts/${a.id}`} className="font-medium text-indigo-600 hover:text-indigo-500">
                        {m.common.open}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-600">{t.quietHelp}</p>
        </div>
        </>
      )}

      {stalled.length > 0 && (
        <section aria-labelledby="stalled" className={cx(ui.card, "mt-8")}>
          <header className="border-b border-slate-100 px-5 py-4">
            <h2 id="stalled" className="font-semibold text-slate-900">
              {fmt(t.stalled, { n: stalled.length })}
            </h2>
            <p className="mt-1 text-sm text-slate-600">{t.stalledHelp}</p>
          </header>
          <ul className="divide-y divide-slate-100">
            {stalled.map(({ attempt: a, content, testTitle, name, login, group: g }) => {
              const order = availableSections(content);
              const none = neverBegun(a, content);
              const other = others.get(a.userId) ?? [];
              const finished = other.find((o) => o.status !== "in_progress");
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
                  <div className="min-w-56 flex-1">
                    <p className="font-medium text-slate-900">{name}</p>
                    <p className="text-xs text-slate-500">{[login, g].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="min-w-56 flex-1 text-sm text-slate-700">
                    <p>{testTitle}</p>
                    <p className="text-xs text-slate-600">
                      {none || !a.currentSection
                        ? t.notBegun
                        : fmt(t.stoppedBefore, { section: sectionNames(m.common, content.format)[a.currentSection], i: order.indexOf(a.currentSection) + 1, n: order.length })}
                      {" · "}
                      {formatDate(a.lastSeenAt ?? a.startedAt)}
                      {(a.leftCount ?? 0) > 0 && ` · ${t.leftPage}: ${a.leftCount}`}
                    </p>
                    {other.length === 0 ? (
                      <p className="mt-1 text-xs text-slate-600">{t.noOther}</p>
                    ) : (
                      other.map((o) => (
                        <p key={o.id} className="mt-1 text-xs font-medium text-slate-900">
                          <Link href={`/admin/attempts/${o.id}`} className="underline underline-offset-2 hover:text-indigo-600">
                            {o.testTitle}
                          </Link>
                          {": "}
                          {fmt(o.status === "in_progress" ? t.otherOpen : t.otherDone, { time: formatDate(o.submittedAt ?? o.startedAt) })}
                        </p>
                      ))
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <Link href={`/admin/attempts/${a.id}`} className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
                      {m.common.open}
                    </Link>
                    {!none && (
                      <CloseButton attemptId={a.id} remove={false} label={t.submitNow} confirm={fmt(t.submitConfirm, { name })} cancel={m.common.cancel} />
                    )}
                    {(none || finished) && (
                      <CloseButton
                        attemptId={a.id}
                        remove
                        label={t.removeAttempt}
                        confirm={finished && !none ? fmt(t.removeOtherConfirm, { name, test: testTitle, other: finished.testTitle }) : fmt(t.removeConfirm, { name })}
                        cancel={m.common.cancel}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
