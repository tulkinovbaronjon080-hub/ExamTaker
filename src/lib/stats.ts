import type { Attempt, SectionKey } from "@/db/schema";
import { generalSections, generalTotal, includedSkills, usesPoints, markSection } from "./scoring";
import { QUESTION_SECTIONS, type QuestionSectionKey, type TestContent } from "./test-schema";

/**
 * Statistics for one test over its finished attempts: average / lowest / highest per section
 * and overall, and how many students got each auto-marked question right. Pure, for testing.
 */

export type ScoreSummary = {
  /** "listening" … "writing", or "total" (General English) / "overall" (IELTS band). */
  key: SectionKey | "total" | "overall";
  /** Points out of (General English) or null for a band out of 9. */
  outOf: number | null;
  /** Attempts with a score for this (writing waits for the teacher). */
  count: number;
  avg: number | null;
  min: number | null;
  max: number | null;
};

export type QuestionStat = {
  section: QuestionSectionKey;
  n: number;
  correct: number;
  /** Students who wrote or chose something. */
  answered: number;
  /** Everyone who finished the test. */
  total: number;
  /** Share of everyone who got it right, 0–1. */
  rate: number;
  /** The correct answer, for the teacher. */
  answer: string;
};

export type TestStats = { attempts: number; summary: ScoreSummary[]; questions: QuestionStat[] };

const round1 = (n: number) => Math.round(n * 10) / 10;

function summarize(key: ScoreSummary["key"], outOf: number | null, values: (number | null | undefined)[]): ScoreSummary {
  const v = values.filter((x): x is number => typeof x === "number");
  if (v.length === 0) return { key, outOf, count: 0, avg: null, min: null, max: null };
  return {
    key,
    outOf,
    count: v.length,
    avg: round1(v.reduce((s, x) => s + x, 0) / v.length),
    min: Math.min(...v),
    max: Math.max(...v),
  };
}

export function testStats(content: TestContent, attempts: Attempt[]): TestStats {
  const done = attempts.filter((a) => a.status !== "in_progress");
  const summary: ScoreSummary[] = [];

  if (usesPoints(content)) {
    for (const s of generalSections(content)) {
      summary.push(summarize(s.key, s.max, done.map((a) => a.feedback.points?.[s.key])));
    }
    const { max } = generalTotal(content, {});
    summary.push(summarize("total", max, done.map((a) => generalTotal(content, a.feedback.points ?? {}).total)));
  } else {
    const skills = includedSkills(content);
    const band: Partial<Record<SectionKey, (a: Attempt) => number | null>> = {
      listening: (a) => a.listeningBand,
      reading: (a) => a.readingBand,
      writing: (a) => a.writingBand,
      speaking: (a) => a.speakingBand,
    };
    for (const key of ["listening", "reading", "writing", "speaking"] as const) {
      if (skills[key]) summary.push(summarize(key, null, done.map((a) => band[key]!(a))));
    }
    summary.push(summarize("overall", null, done.map((a) => a.overallBand)));
  }

  const questions: QuestionStat[] = [];
  for (const section of QUESTION_SECTIONS) {
    const byNumber = new Map<number, QuestionStat>();
    for (const a of done) {
      for (const q of markSection(content, section, a.answers) ?? []) {
        const stat = byNumber.get(q.n) ?? {
          section,
          n: q.n,
          correct: 0,
          answered: 0,
          total: 0,
          rate: 0,
          answer: q.correct,
        };
        stat.total += 1;
        if (q.given.trim()) stat.answered += 1;
        if (q.isCorrect) stat.correct += 1;
        byNumber.set(q.n, stat);
      }
    }
    for (const stat of [...byNumber.values()].sort((a, b) => a.n - b.n)) {
      stat.rate = stat.total ? stat.correct / stat.total : 0;
      questions.push(stat);
    }
  }

  return { attempts: done.length, summary, questions };
}
