import { describe, expect, it } from "vitest";
import { SAMPLE_GENERAL, SAMPLE_SPEAKING, SAMPLE_TEST } from "@/lib/sample-test";
import {
  binaryChoices,
  countQuestions,
  groupsOf,
  questionNumbers,
  speakingNumbers,
  stripAnswers,
  testContentSchema,
  examMinutes,
} from "@/lib/test-schema";

const issues = (input: unknown) => {
  const r = testContentSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("testContentSchema", () => {
  it("lasts as long as its one clock, or its sections together", () => {
    const writing = { durationMinutes: 25, tasks: [{ prompt: "Write." }] };
    const test = (over: object) => testContentSchema.parse({ format: "general", writing, ...over });
    expect(examMinutes(test({}))).toBe(25);
    expect(examMinutes(test({ totalMinutes: 90 }))).toBe(90);
    expect(testContentSchema.safeParse({ writing, totalMinutes: 0 }).success).toBe(false);
  });

  it("accepts the sample tests", () => {
    expect(issues(SAMPLE_TEST)).toEqual([]);
    expect(issues(SAMPLE_GENERAL)).toEqual([]);
    expect(issues({ ...SAMPLE_TEST, speaking: SAMPLE_SPEAKING })).toEqual([]);
  });

  it("defaults to the IELTS format", () => {
    const { format, ...rest } = SAMPLE_TEST;
    expect(format).toBe("ielts");
    expect(testContentSchema.parse(rest).format).toBe("ielts");
  });

  it("needs at least one section", () => {
    expect(issues({})).toContain("A test needs at least one section.");
  });

  it("rejects a question number used twice in a section", () => {
    const g = { type: "gap", questions: [{ n: 1, prompt: "a ___", answer: "x" }] };
    const msg = issues({ grammar: { parts: [{ groups: [g, g] }] } });
    expect(msg).toContain("Question number 1 is used more than once in grammar.");
  });

  it("rejects a matching answer that is not an option key", () => {
    const g = {
      type: "matching",
      options: [
        { key: "A", text: "one" },
        { key: "B", text: "two" },
      ],
      questions: [{ n: 1, prompt: "Speaker 1", answer: "C" }],
    };
    expect(issues({ vocabulary: { parts: [{ groups: [g] }] } })).toContain(
      'vocabulary Q1: answer "C" is not one of the option keys.',
    );
  });

  it("rejects a multiple-choice answer beyond the options", () => {
    const g = { type: "mcq", questions: [{ n: 1, prompt: "?", options: ["a", "b"], answer: "C" }] };
    expect(issues({ listening: { parts: [{ groups: [g] }] } })).toContain("listening Q1: answer C but only 2 options.");
  });

  it("keeps NOT GIVEN for IELTS tests only", () => {
    const tf = (answer: string) => ({ type: "tfng", questions: [{ n: 1, prompt: "It rained.", answer }] });
    const test = (format: string, answer: string) => issues({ format, vocabulary: { parts: [{ groups: [tf(answer)] }] } });
    const message = "vocabulary Q1: NOT GIVEN is only an IELTS answer. Choose TRUE or FALSE.";
    expect(test("ielts", "NOT GIVEN")).not.toContain(message);
    expect(test("general", "NOT GIVEN")).toContain(message);
    expect(test("general", "FALSE")).toEqual([]);
    expect(binaryChoices("tfng", "ielts")).toEqual(["TRUE", "FALSE", "NOT GIVEN"]);
    expect(binaryChoices("tfng", undefined)).toEqual(["TRUE", "FALSE", "NOT GIVEN"]);
    expect(binaryChoices("tfng", "general")).toEqual(["TRUE", "FALSE"]);
    expect(binaryChoices("ynng", "education")).toEqual(["YES", "NO"]);
  });

  it("rejects duplicate speaking numbers", () => {
    const part = { questions: [{ n: 1, prompt: "Hi" }, { n: 1, prompt: "Again" }] };
    expect(issues({ speaking: { parts: [part] } })).toContain("Question number 1 is used more than once in speaking.");
  });
});

describe("helpers", () => {
  const ielts = testContentSchema.parse({ ...SAMPLE_TEST, speaking: SAMPLE_SPEAKING });
  const general = testContentSchema.parse(SAMPLE_GENERAL);

  it("counts questions per section", () => {
    const c = countQuestions(general);
    expect(c.grammar).toBe(questionNumbers(groupsOf(general, "grammar")!).length);
    expect(c.writing).toBe(1);
    expect(c.speaking).toBe(0);
    expect(countQuestions(ielts).speaking).toBe(speakingNumbers(ielts).length);
  });

  it("returns null groups for missing sections", () => {
    expect(groupsOf(ielts, "vocabulary")).toBeNull();
    expect(groupsOf(general, "reading")?.length).toBeGreaterThan(0);
  });

  it("never sends answers to the browser", () => {
    const stripped = stripAnswers(groupsOf(ielts, "listening")!);
    expect(JSON.stringify(stripped)).not.toContain('"answer"');
    expect(stripped[0].questions.length).toBeGreaterThan(0);
  });
});
