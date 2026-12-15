import { describe, expect, it } from "vitest";
import { gradeSchema, parseGrade, systemPrompt, userPrompt } from "@/lib/ai-grading-core";
import { EDUCATION_TEMPLATE_SAMPLE, parseEducationTest } from "@/lib/import/education";
import { resultTable } from "@/lib/result-table";
import { SAMPLE_EDUCATION, SAMPLE_GENERAL } from "@/lib/sample-test";
import { autoPoints, generalTotal, markSection, usesPoints } from "@/lib/scoring";
import { defaultSubject } from "@/lib/subject-rules";
import { type TestContent, testContentSchema } from "@/lib/test-schema";

const c = testContentSchema.parse(SAMPLE_EDUCATION);

describe("Education Society", () => {
  it("gives points for words and test automatically, reflection by question", () => {
    expect(usesPoints(c)).toBe(true);
    const points = autoPoints(c, { V1: "ustoz", V2: "Bilim", V3: "uy", V4: "jamiyat", M1: "A", M2: "B" });
    expect(points).toEqual({ vocabulary: 15, mcq: 10 });
    expect(generalTotal(c, { ...points, writing: 45 })).toEqual({ total: 70, max: 100 });
    const headers = resultTable(c, []).columns.map((x) => x.header);
    expect(headers).toEqual(expect.arrayContaining(["Words (/20)", "Test (/20)", "Reflection (/60)", "Total (/100)"]));
    expect(defaultSubject("education")).toBe("Education Society");
  });

  it("accepts a translation however the apostrophe is typed, and several right ones", () => {
    const right = (V1: string) => markSection(c, "vocabulary", { V1 })![0].isCorrect;
    for (const said of ["o‘qituvchi", "o'qituvchi", "Oʻqituvchi", "o`qituvchi", "oqituvchi", " O’QITUVCHI. ", "ustoz, muallim", "ustoz / o'qituvchi"]) {
      expect(right(said), said).toBe(true);
    }
    for (const said of ["", "'", ",", "o‘quvchi", "ustoz, o‘quvchi", "maktab"]) expect(right(said), said).toBe(false);
  });

  it("has only its own sections; tests without a format stay IELTS", () => {
    const errors = (x: unknown) => testContentSchema.safeParse(x).error?.issues.map((i) => i.path[0]) ?? [];
    expect(errors({ ...SAMPLE_EDUCATION, grammar: SAMPLE_GENERAL.grammar })).toEqual(["grammar"]);
    expect(usesPoints({ reading: {} } as unknown as TestContent)).toBe(false);
  });

  it("asks the AI about the content of each answer, not about English", () => {
    const system = systemPrompt("uz", c);
    expect(system).toContain("Education, Society and Culture");
    expect(system).not.toContain("not in English");
    expect(userPrompt(c, { W1: "Birinchi javob" })).toMatch(/c0: 1-savol \(maximum 30\)[\s\S]*Question 1[\s\S]*Birinchi javob[\s\S]*Question 2[\s\S]*\(nothing written\)/);
    expect(Object.keys(gradeSchema(c).properties.criteria.properties)).toEqual(["c0", "c1"]);
    const reply = { criteria: { c0: { reason: "", score: 24.5 }, c1: { reason: "", score: 0 } }, strengths: "", mistakes: [], next: "" };
    expect(parseGrade(JSON.stringify(reply), c).scores).toEqual([24.5, 0]);
  });
});

describe("Education Society importer", () => {
  it("reads the template into the sample test", () => {
    const r = parseEducationTest(EDUCATION_TEMPLATE_SAMPLE);
    expect(r.warnings).toEqual([]);
    expect(r.notes).toEqual([]);
    expect(testContentSchema.parse(r.content)).toEqual(c);
  });

  // The way Word's tables come out: a cell per line, numbers down the columns, and an answer sheet after the test.
  const paper = [
    " READ INSTRUCTIONS FIRST / KO‘RSATMALAR ",
    "All answers should be written in the space provided.",
    "YAKUNIY NAZORAT  |  FINAL EXAM",
    "ED110. TA’LIM VA JAMIYAT   •   B-variant  |  Variant B",
    "1A. So‘zlar | Words", "1B. Test | MCQ", "2. Refleksiya | Reflection", "Jami | Total",
    "20 ball · 12 daqiqa", "20 ball · 18 daqiqa", "60 ball · 55 daqiqa", "100 ball · 85 daqiqa",
    "Barcha javoblarni javoblar varaqasiga yozing.  |  Write all answers on the answer sheet.",
    "1-qism A. So‘zlar tarjimasi (20 ball)  |  Part 1A. Translation (20 points)",
    "1.", "", "school", "", "3.", "", "book", "", "2.", "", "lesson", "",
    "1-qism B. Test: to‘g‘ri javobni tanlang (20 ball)  |  Part 1B. Multiple choice (20 points)",
    "1. 2022-yilda sinfga yangi o‘quvchi keldi. Test emas, suhbat kerak. Nima qilasiz?",
    "A)  Kutaman", "B)  Suhbatlashaman",
    "2. Qaysi biri qonun?",
    "A)  Birinchi    B)  Ikkinchi",
    "JAVOBLAR VARAQASI  |  ANSWER SHEET",
    "F.I.Sh. | Name:",
    "1-qism. A. So‘zlar tarjimasi  |  Part 1A. Translation", "1", "2", "3",
    "1-qism. B. Test javoblari  |  Part 1B. Multiple choice answers", "№", "1", "2", "Javob | Answer",
    "2-qism. 1-savol (35 ball)  |  Part 2. Question 1 (35 points)",
    "Javobni 3 qadamda yozing.  |  Answer in 3 steps.",
    "Oila haqida yozing. Test va so‘zlar haqida ham.",
    "2-qism. 2-savol (25 ball)  |  Part 2. Question 2 (25 points)",
    "Kitob haqida yozing.",
    "1A  ___ / 20", "1B  ___ / 20", "1-savol  ___ / 35", "JAMI | TOTAL  ___ / 100",
  ];

  it("reads a printed paper with an answer sheet and no key", () => {
    const r = parseEducationTest(paper.join("\n"));
    expect(r.warnings).toEqual([]);
    expect(r.notes?.[0]).toMatch(/^5 question/);
    expect(r.title).toBe("ED110. TA’LIM VA JAMIYAT — B-variant");
    const t = r.content as unknown as TestContent;
    expect(t.vocabulary!.parts[0].groups[0].questions.map((q) => [q.n, q.prompt])).toEqual([[1, "school"], [2, "lesson"], [3, "book"]]);
    expect(t.mcq!.parts[0].groups[0].questions.map((q) => q.options)).toEqual([["Kutaman", "Suhbatlashaman"], ["Birinchi", "Ikkinchi"]]);
    expect([t.vocabulary!.durationMinutes, t.mcq!.durationMinutes, t.writing!.durationMinutes]).toEqual([12, 18, 55]);
    expect(t.totalMinutes).toBe(85);
    expect(t.writing!.tasks.map((x) => x.prompt)).toEqual([
      "Javobni 3 qadamda yozing.\nAnswer in 3 steps.\n\nOila haqida yozing. Test va so‘zlar haqida ham.",
      "Javobni 3 qadamda yozing.\nAnswer in 3 steps.\n\nKitob haqida yozing.",
    ]);
    expect(t.writing!.rubric!.map((x) => x.max)).toEqual([35, 25]);
  });

  it("takes the answers from a key at the end", () => {
    const r = parseEducationTest([...paper, "JAVOBLAR KALITI", "1A", "1. maktab", "2. dars / mashg‘ulot", "3. kitob", "Test: 1 B 2 A"].join("\n"));
    expect([r.warnings, r.notes]).toEqual([[], []]);
    const t = testContentSchema.parse(r.content);
    expect(autoPoints(t, { V1: "maktab", V2: "mashgulot", V3: "kitob", M1: "B", M2: "A" })).toEqual({ vocabulary: 20, mcq: 20 });
  });
});
