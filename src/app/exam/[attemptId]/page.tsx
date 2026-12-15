import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CameraWatch } from "@/components/exam/CameraWatch";
import { ExamShell } from "@/components/exam/ExamShell";
import { PhotoGate } from "@/components/exam/PhotoGate";
import type { ExamProps } from "@/components/exam/types";
import { availableSections, isLate, loadAttemptWithTest, SECTION_PREFIX, sectionDeadline, serverNow, syncExpiredSections } from "@/lib/attempts";
import { fmt } from "@/i18n";
import { getLocale, getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { photoMissing } from "@/lib/exam-photo";
import { optionOrder } from "@/lib/exam-rules";
import { shownNumbers, shuffleGroup } from "@/lib/question-order";
import { countQuestions, groupsOf, QUESTION_SECTIONS, type QuestionGroup, type QuestionSectionKey, stripAnswers } from "@/lib/test-schema";

// The browser must not offer to translate the exam.
export const metadata: Metadata = { title: "Exam", other: { google: "notranslate" } };

/** Time for the AI marking that runs after the response is sent (see lib/ai-grading.ts). */
export const maxDuration = 120;

export default async function ExamPage({ params }: PageProps<"/exam/[attemptId]">) {
  const user = await requireUser();
  const { attemptId } = await params;
  const row = await loadAttemptWithTest(Number(attemptId));
  if (!row) notFound();
  if (row.attempt.userId !== user.id) {
    // Staff following a student's exam link get that submission; another student gets nothing.
    if (user.role === "student") notFound();
    redirect(`/admin/attempts/${row.attempt.id}`);
  }

  const content = row.test.content;
  // If the candidate left while a section was running, close the sections whose time is over.
  const attempt = await syncExpiredSections(row.attempt, content, isLate(row.attempt, row.test, user.role));
  if (attempt.status !== "in_progress" || !attempt.currentSection) {
    redirect(`/student/results/${attempt.id}`);
  }

  if (await photoMissing(attempt, row.test, user.role)) {
    const m = await getMessages();
    return (
      <PhotoGate
        attemptId={attempt.id}
        testTitle={row.test.title}
        candidate={user.name}
        t={m.examPhoto}
        privacy={row.test.cameraWatch ? m.cameraWatch.before : m.examPhoto.privacy}
      />
    );
  }

  const section = attempt.currentSection;
  const order = availableSections(content);
  const prefix = SECTION_PREFIX[section];

  // Only this section's answers and content go to the browser — never the answer key.
  const answers = Object.fromEntries(Object.entries(attempt.answers).filter(([k]) => k.startsWith(prefix)));

  const props: ExamProps = {
    attemptId: attempt.id,
    testTitle: row.test.title,
    candidate: { name: user.name, id: user.id, login: user.login },
    section,
    sectionNumber: order.indexOf(section) + 1,
    totalSections: order.length,
    durationMinutes: content.totalMinutes ?? content[section]!.durationMinutes,
    wholeExam: content.totalMinutes != null,
    sections: order.map((s) => {
      const total = countQuestions(content)[s];
      const answered = Object.entries(attempt.answers).filter(([k, v]) => k.startsWith(SECTION_PREFIX[s]) && v.trim()).length;
      return { section: s, total, answered: Math.min(answered, total) };
    }),
    deadline: sectionDeadline(attempt, content),
    serverNow: serverNow(),
    answers,
    leftCount: attempt.leftCount ?? 0,
    format: content.format ?? "ielts",
  };

  // The exam stays in English; before it starts, add a short help line in the student's own language.
  if (!props.deadline && (await getLocale()) !== "en") {
    const h = (await getMessages()).examHelp;
    const classroom = section === "listening" && (content.listening?.classroomMode || !hasListeningAudio(content));
    const education: Partial<Record<typeof section, string>> = content.format === "education" ? h.education : {};
    const timer = content.totalMinutes ? `${fmt(h.wholeExam, { n: content.totalMinutes })} ${h.timer}` : h.timer;
    props.help = { title: h.title, text: classroom ? h.listeningClassroom : (education[section] ?? h[section]), timer };
  }

  if ((section === "grammar" || section === "vocabulary" || section === "mcq") && content[section]) {
    const own = (g: QuestionGroup) => (attempt.shuffleQuestions ? shuffleGroup(attempt.id, prefix, g) : g);
    props.questions = {
      parts: content[section].parts.map((p, i) => ({ title: p.title || `Part ${i + 1}`, groups: stripAnswers(p.groups.map(own)) })),
    };
    props.shownNumbers = shownNumbers(content, section, attempt) ?? undefined;
  }

  if (section === "listening" && content.listening) {
    const l = content.listening;
    const audio = l.audioUrl
      ? [{ url: l.audioUrl, part: null }]
      : l.parts.flatMap((p, i) => (p.audioUrl ? [{ url: p.audioUrl, part: i }] : []));
    // Classroom mode: the teacher plays the recording through the room speakers, so the
    // browser gets no audio at all. A test without any audio files is treated the same way.
    const classroomMode = (l.classroomMode ?? false) || audio.length === 0;
    props.listening = {
      parts: l.parts.map((p, i) => ({ title: p.title || `Part ${i + 1}`, groups: stripAnswers(p.groups) })),
      audio: classroomMode ? [] : audio,
      classroomMode,
    };
  }
  if (section === "reading" && content.reading) {
    props.reading = {
      passages: content.reading.passages.map((p) => ({
        title: p.title,
        subtitle: p.subtitle,
        paragraphs: p.paragraphs,
        labelled: p.labelled,
        groups: stripAnswers(p.groups),
      })),
    };
  }
  if (section === "writing" && content.writing) {
    props.writing = { tasks: content.writing.tasks };
  }
  if (section === "speaking" && content.speaking) {
    props.speaking = {
      parts: content.speaking.parts.map((p, i) => ({ ...p, title: p.title || `Part ${i + 1}` })),
    };
  }

  // Shuffled multiple-choice options: each student gets their own order, the same on every reload.
  if (row.test.shuffleOptions && (QUESTION_SECTIONS as readonly string[]).includes(section)) {
    const order: Record<string, number[]> = {};
    for (const g of groupsOf(content, section as QuestionSectionKey) ?? []) {
      if (g.type !== "mcq") continue;
      for (const q of g.questions) order[`${prefix}${q.n}`] = optionOrder(attempt.id, `${prefix}${q.n}`, q.options.length);
    }
    props.optionOrder = order;
  }

  // Fresh client state for each section, and again when the instructions screen gives way to the timed test.
  const shell = <ExamShell key={`${attempt.id}-${section}-${props.deadline ? "live" : "intro"}`} {...props} />;
  if (!row.test.cameraWatch || user.role !== "student") return shell;
  return (
    <>
      {shell}
      <CameraWatch key={`camera-${attempt.id}`} attemptId={attempt.id} running={props.deadline != null} t={(await getMessages()).cameraWatch} />
    </>
  );
}

function hasListeningAudio(content: { listening?: { audioUrl?: string; parts: { audioUrl?: string }[] } }) {
  const l = content.listening;
  return Boolean(l && (l.audioUrl || l.parts.some((p) => p.audioUrl)));
}
