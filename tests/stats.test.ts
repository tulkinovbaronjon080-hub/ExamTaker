import { describe, expect, it } from "vitest";
import type { Attempt } from "@/db/schema";
import { SAMPLE_GENERAL } from "@/lib/sample-test";
import { testStats } from "@/lib/stats";
import { testContentSchema } from "@/lib/test-schema";

const general = testContentSchema.parse(SAMPLE_GENERAL);

const attempt = (over: Partial<Attempt>): Attempt => ({
  id: 1,
  testId: 1,
  userId: 1,
  status: "graded",
  currentSection: null,
  sectionStartedAt: null,
  answers: {},
  listeningRaw: null,
  listeningTotal: null,
  listeningBand: null,
  readingRaw: null,
  readingTotal: null,
  readingBand: null,
  writingBand: null,
  speakingBand: null,
  overallBand: null,
  feedback: {},
  startedAt: new Date(),
  submittedAt: new Date(),
  gradedBy: null,
  gradedAt: null,
  shuffleQuestions: null,
  leftCount: null,
  lastSeenAt: null,
  retakeAllowed: null,
  emailed: null,
  cameraWarnings: null,
  ...over,
});

describe("testStats", () => {
  it("averages points per section and the total, leaving out unfinished attempts", () => {
    const points = (listening: number, writing?: number) => ({
      listening,
      reading: 10,
      grammar: 10,
      vocabulary: 10,
      ...(writing == null ? {} : { writing }),
    });
    const stats = testStats(general, [
      attempt({ feedback: { points: points(20, 20) } }),
      attempt({ feedback: { points: points(10, 10) } }),
      attempt({ status: "submitted", feedback: { points: points(0) } }),
      attempt({ status: "in_progress", feedback: { points: points(5, 5) } }),
    ]);
    expect(stats.attempts).toBe(3);
    const listening = stats.summary.find((s) => s.key === "listening")!;
    expect(listening).toMatchObject({ count: 3, avg: 10, min: 0, max: 20, outOf: 20 });
    // Writing not marked yet for one student: only two totals.
    const total = stats.summary.find((s) => s.key === "total")!;
    expect(total).toMatchObject({ count: 2, min: 50, max: 70, avg: 60, outOf: 100 });
  });

  it("counts right, wrong and empty answers per question", () => {
    const stats = testStats(general, [
      attempt({ answers: { L1: "B" } }),
      attempt({ answers: { L1: "A" } }),
      attempt({ answers: {} }),
    ]);
    const q1 = stats.questions.find((q) => q.section === "listening" && q.n === 1)!;
    expect(q1).toMatchObject({ correct: 1, answered: 2, total: 3, answer: "B" });
    expect(q1.rate).toBeCloseTo(1 / 3);
  });
});
