import type { SectionKey } from "@/db/schema";
import type { ExamFormat, PublicGroup } from "@/lib/test-schema";

export type ExamPart = {
  /** Tab label in the bottom navigation, e.g. "Part 1". */
  label: string;
  /** Question numbers in this part (for writing: the task number). */
  numbers: number[];
};

export type ListeningData = {
  parts: { title: string; groups: PublicGroup[] }[];
  /** Recordings played in order. Empty in classroom mode. */
  audio: { url: string; part: number | null }[];
  /** Classroom mode: the teacher plays the audio through the room speakers; no player in the browser. */
  classroomMode: boolean;
};

export type ReadingData = {
  passages: {
    title: string;
    subtitle?: string;
    paragraphs: string[];
    labelled: boolean;
    groups: PublicGroup[];
  }[];
};

export type WritingData = {
  tasks: { prompt: string; imageUrl?: string; minWords: number; maxWords?: number }[];
};

/** Grammar / Vocabulary / Multiple Choice: groups of questions, no passage or audio. */
export type QuestionsData = {
  parts: { title: string; groups: PublicGroup[] }[];
};

export type SpeakingData = {
  parts: {
    title: string;
    instructions: string;
    prepSeconds: number;
    answerSeconds: number;
    questions: { n: number; prompt: string }[];
  }[];
};

export type ExamProps = {
  attemptId: number;
  testTitle: string;
  /** login: the student ID (or email) shown in the header. */
  candidate: { name: string; id: number; login: string };
  section: SectionKey;
  sectionNumber: number;
  totalSections: number;
  /** Of this section, or of the whole exam when it has one clock (wholeExam). */
  durationMinutes: number;
  wholeExam: boolean;
  /** Every section in order, with how much of it was answered when this one opened. */
  sections: { section: SectionKey; answered: number; total: number }[];
  /** Epoch ms when the section closes; null = instructions screen. */
  deadline: number | null;
  serverNow: number;
  answers: Record<string, string>;
  /**
   * Multiple-choice options in this student's own order, by answer key ("R14" → [2, 0, 1]).
   * Only when the test shuffles options; the stored answer is still the original letter.
   */
  optionOrder?: Record<string, number[]>;
  /** When the questions are in this student's own order: the number to show for each, by the test's own number. */
  shownNumbers?: Record<number, number>;
  /** Times the student has already left the exam page in this attempt. */
  leftCount?: number;
  /** "ielts", or a course test: "general" (General English) "academic" (Academic English) or "education" (Education Society). */
  format: ExamFormat;
  /** Short help in the student's interface language on the instructions screen (absent when it is English). */
  help?: { title: string; text: string; timer: string };
  listening?: ListeningData;
  /** Grammar or Vocabulary section. */
  questions?: QuestionsData;
  reading?: ReadingData;
  writing?: WritingData;
  speaking?: SpeakingData;
};

export const PREFIX: Record<SectionKey, string> = {
  listening: "L",
  reading: "R",
  grammar: "G",
  vocabulary: "V",
  mcq: "M",
  writing: "W",
  speaking: "S",
};
