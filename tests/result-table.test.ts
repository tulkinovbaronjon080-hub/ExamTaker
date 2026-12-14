import { describe, expect, it } from "vitest";
import type { Attempt } from "@/db/schema";
import {
  dayValue,
  filtersToQuery,
  parseDay,
  parseResultFilters,
  resultTable,
  type ResultRow,
  sheetName,
  singleDay,
} from "@/lib/result-table";
import { SAMPLE_GENERAL, SAMPLE_TEST } from "@/lib/sample-test";
import { testContentSchema } from "@/lib/test-schema";

const attempt = (over: Partial<Attempt> = {}): Attempt => ({
  id: 1,
  testId: 1,
  userId: 1,
  status: "graded",
  currentSection: null,
  sectionStartedAt: null,
  answers: {},
  listeningRaw: 8,
  listeningTotal: 10,
  listeningBand: 7,
  readingRaw: 6,
  readingTotal: 10,
  readingBand: 6,
  writingBand: 6.5,
  speakingBand: null,
  overallBand: 6.5,
  feedback: {},
  startedAt: new Date(2026, 11, 5, 9, 0),
  submittedAt: new Date(2026, 11, 5, 10, 30),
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
const row = (a: Attempt): ResultRow => ({ attempt: a, studentName: "Ali Valiyev", studentLogin: "U2210345", studentGroup: "101" });

describe("filters", () => {
  it("parses valid values and ignores the rest", () => {
    const f = parseResultFilters({ status: "graded", test: "3", from: "2026-12-01", to: "2026-12-31" });
    expect(f.status).toBe("graded");
    expect(f.testId).toBe(3);
    // Days are in Tashkent time (UTC+5), whatever the server's own zone.
    expect(f.from).toEqual(new Date("2026-11-30T19:00:00.000Z"));
    // "to" includes the whole last day.
    expect(f.to).toEqual(new Date("2026-12-31T18:59:59.999Z"));

    expect(parseResultFilters({ status: "hacked", test: "-1", from: "yesterday" })).toEqual({
      status: null,
      testId: null,
      subject: null,
      group: null,
      from: null,
      to: null,
    });
  });

  it("takes day=… as a single whole day, and names it", () => {
    const f = parseResultFilters({ day: "2026-12-05", from: "2026-01-01", to: "2026-12-31" });
    expect(f.from).toEqual(new Date("2026-12-04T19:00:00.000Z"));
    expect(f.to).toEqual(new Date("2026-12-05T18:59:59.999Z"));
    expect(singleDay(f)).toBe("2026-12-05");
    expect(filtersToQuery(f)).toBe("?from=2026-12-05&to=2026-12-05");
    expect(singleDay(parseResultFilters({ from: "2026-12-01", to: "2026-12-05" }))).toBeNull();
    expect(singleDay(parseResultFilters({ from: "2026-12-01" }))).toBeNull();
  });

  it("rejects impossible dates", () => {
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("2026-2-3")).toBeNull();
  });

  it("writes filters back as a query string", () => {
    const f = parseResultFilters({ test: "3", from: "2026-12-01", to: "2026-12-31" });
    expect(filtersToQuery(f)).toBe("?test=3&from=2026-12-01&to=2026-12-31");
    expect(filtersToQuery(f, { status: "submitted", testId: null })).toBe("?status=submitted&from=2026-12-01&to=2026-12-31");
    expect(filtersToQuery(parseResultFilters({}))).toBe("");
    expect(dayValue(null)).toBe("");
    expect(filtersToQuery(parseResultFilters({ group: " 101 ", test: "2" }))).toBe("?test=2&group=101");
    expect(filtersToQuery(parseResultFilters({ subject: "Academic English" }))).toBe("?subject=Academic+English");
  });
});

describe("resultTable", () => {
  it("IELTS: correct answers and bands for the test's skills only", () => {
    const lrw = testContentSchema.parse({ ...SAMPLE_TEST, speaking: undefined });
    const t = resultTable(lrw, [row(attempt())]);
    expect(t.columns.map((c) => c.header)).toEqual([
      "Student",
      "Student ID / email",
      "Group",
      "Started",
      "Submitted",
      "Status",
      "Left the exam page",
      "Listening correct",
      "Listening band",
      "Reading correct",
      "Reading band",
      "Writing band",
      "Overall band",
    ]);
    expect(t.rows[0][2]).toBe("101");
    expect(t.rows[0].slice(5)).toEqual(["Graded", 0, 8, 7, 6, 6, 6.5, 6.5]);
  });

  it("General English: points per section, total and percent", () => {
    const general = testContentSchema.parse(SAMPLE_GENERAL);
    const points = { listening: 18, reading: 15, grammar: 12.5, vocabulary: 20, writing: 17 };
    const t = resultTable(general, [
      row(attempt({ feedback: { points } })),
      row(attempt({ status: "submitted", leftCount: 3, feedback: { points: { listening: 10 } } })),
    ]);
    expect(t.columns.slice(7).map((c) => c.header)).toEqual([
      "Listening (/20)",
      "Reading (/20)",
      "Grammar (/20)",
      "Vocabulary (/20)",
      "Writing (/20)",
      "Total (/100)",
      "%",
    ]);
    expect(t.rows[0].slice(7)).toEqual([18, 15, 12.5, 20, 17, 82.5, 82.5]);
    // Not marked yet: no total.
    expect(t.rows[1].slice(5)).toEqual(["Awaiting grading", 3, 10, null, null, null, null, null, null]);
  });
});

describe("sheetName", () => {
  it("removes characters Excel does not allow and keeps names unique", () => {
    const taken = new Set<string>();
    expect(sheetName("Midterm: Group [A]/B?", taken)).toBe("Midterm Group A B");
    expect(sheetName("A very long test title that goes on and on", taken)).toHaveLength(31);
    expect(sheetName("midterm group a b", taken)).toBe("midterm group a b (2)");
    expect(sheetName("   ", taken)).toBe("Results");
  });
});
