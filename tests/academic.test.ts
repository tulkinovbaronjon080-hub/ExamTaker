import { describe, expect, it } from "vitest";
import { ACADEMIC_TEMPLATE_SAMPLE, parseGeneralTemplate } from "@/lib/import/general";
import { resultTable } from "@/lib/result-table";
import { SAMPLE_ACADEMIC, SAMPLE_GENERAL } from "@/lib/sample-test";
import { autoPoints, generalTotal, needsTeacher, usesPoints } from "@/lib/scoring";
import { countQuestions, testContentSchema } from "@/lib/test-schema";

const c = testContentSchema.parse(SAMPLE_ACADEMIC);

describe("Academic English", () => {
  it("is marked in points: multiple choice automatically, writing by its criteria", () => {
    expect(usesPoints(c)).toBe(true);
    expect(needsTeacher(c)).toBe(true);
    expect(countQuestions(c)).toMatchObject({ mcq: 4, writing: 1, grammar: 0 });
    const points = autoPoints(c, { M1: "B", M2: "A", M3: "B", M4: "D" });
    expect(points).toEqual({ mcq: 60 });
    expect(generalTotal(c, points)).toEqual({ total: null, max: 100 });
    expect(generalTotal(c, { ...points, writing: 15 }).total).toBe(75);
    const headers = resultTable(c, []).columns.map((x) => x.header);
    expect(headers).toContain("Multiple Choice (/80)");
    expect(headers).toContain("Total (/100)");
  });

  it("has only multiple choice and writing", () => {
    const errors = (x: unknown) => testContentSchema.safeParse(x).error?.issues.map((i) => i.path[0]) ?? [];
    expect(errors({ ...SAMPLE_ACADEMIC, grammar: SAMPLE_GENERAL.grammar })).toEqual(["grammar"]);
    expect(errors({ ...SAMPLE_GENERAL, mcq: SAMPLE_ACADEMIC.mcq })).toEqual(["mcq"]);
    const gap = { type: "gap", questions: [{ n: 9, prompt: "x ___", answer: "y" }] };
    expect(errors({ ...SAMPLE_ACADEMIC, mcq: { parts: [{ groups: [gap] }] } })).toContain("mcq");
  });
});

describe("Academic English importer", () => {
  it("reads the template into the sample test", () => {
    const r = parseGeneralTemplate(ACADEMIC_TEMPLATE_SAMPLE, "academic");
    expect(r.warnings).toEqual([]);
    expect(r.notes ?? []).toEqual([]);
    expect(testContentSchema.parse(r.content)).toEqual(c);
  });

  it("reads a plain paper: no section name, small letters, a key without a name", () => {
    const r = parseGeneralTemplate(
      [
        "MIDTERM TEST",
        "1. Do not use your phone.",
        "",
        "1. Choose the synonym of rapid.",
        "a) slow",
        "b) fast",
        "c) late",
        "2) The data ___ collected in 2020.",
        "a) were   b) is   c) be",
        "WRITING",
        "Discuss the causes of air pollution.",
        "Write at least 150 words.",
        "Answers:",
        "1 b 2 a",
      ].join("\n"),
      "academic",
    );
    const t = testContentSchema.parse(r.content);
    expect(t.mcq!.points).toBe(80);
    expect(t.mcq!.parts[0].groups.flatMap((g) => g.questions)).toEqual([
      { n: 1, prompt: "Choose the synonym of rapid.", options: ["slow", "fast", "late"], answer: "B" },
      { n: 2, prompt: "The data ___ collected in 2020.", options: ["were", "is", "be"], answer: "A" },
    ]);
    expect(t.writing!.tasks[0]).toMatchObject({ prompt: expect.stringMatching(/air pollution/), minWords: 150 });
  });

  it("says which question has no options", () => {
    const r = parseGeneralTemplate("MULTIPLE CHOICE QUESTIONS\n1. First?\nA) yes\nB) no\n2. Second?\n", "academic");
    expect(r.warnings.join()).toMatch(/Multiple Choice 2: no options/);
  });
});
