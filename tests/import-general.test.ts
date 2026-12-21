import { describe, expect, it } from "vitest";
import { GENERAL_ASSIGNMENT_SAMPLE as GENERAL_TEMPLATE_SAMPLE, GENERAL_TEMPLATE_SAMPLE as FINAL_SAMPLE, parseGeneralTemplate } from "@/lib/import/general";
import { type QuestionGroup, testContentSchema } from "@/lib/test-schema";

const answersOf = (groups: QuestionGroup[]) => groups.flatMap((g) => g.questions.map((q) => q.answer));

describe("General English importer: final exam layout", () => {
  const r = parseGeneralTemplate(FINAL_SAMPLE);
  const c = testContentSchema.parse(r.content);
  const groups = (s: "listening" | "grammar" | "vocabulary") => c[s]!.parts.flatMap((p) => p.groups);

  it("imports the downloadable template as a complete, valid test", () => {
    expect(r.warnings).toEqual([]);
    expect(r.notes ?? []).toEqual([]);
    expect(r.title).toBe("Final Exam — General English");
    expect([c.listening?.points, c.reading?.points, c.grammar?.points, c.vocabulary?.points]).toEqual([20, 20, 10, 10]);
  });

  it("reads Task headings and small-letter options, on one line or one per line", () => {
    const [t1, t2] = groups("listening");
    expect(t1.instructions).toMatch(/^You will hear a conversation/);
    expect(t1.type === "mcq" && t1.questions.map((q) => q.options.length)).toEqual([3, 3, 3]);
    expect(t1.type === "mcq" && t1.questions[0].options).toEqual(["In a café.", "At a bus stop.", "In a library."]);
    expect(t2.questions.map((q) => q.n)).toEqual([4, 5, 6]);
  });

  it("numbers questions Word numbered itself, and splits options typed on the question's line", () => {
    const [gaps, choices] = groups("grammar");
    expect(gaps.questions.map((q) => [q.n, q.answer])).toEqual([[1, "cooks"], [2, "is snowing"], [3, "saw"]]);
    expect(gaps.instructions).not.toMatch(/points/);
    expect(choices.type === "mcq" && choices.questions[1]).toMatchObject({ n: 5, prompt: "___ pen is this?", answer: "B" });
    // A given first letter: the whole word or the rest of it.
    expect(answersOf(groups("vocabulary"))).toEqual([["pharmacy", "harmacy"], ["bedroom", "edroom"], "cold"]);
  });

  it("keeps the reading text with its title, and reads True/False answers written out", () => {
    const passage = c.reading!.passages[0];
    expect(passage.title).toBe("A day at the market");
    expect(passage.paragraphs).toHaveLength(3);
    expect(answersOf(passage.groups)).toEqual(["Saturday", "bread", "cousin", "B", "A", "B"]);
  });

  it("joins a paragraph Word split into lines, and keeps a letter's greeting apart", () => {
    const text = [
      "SECTION 2. READING (20 points).",
      "",
      "A long walk",
      "",
      "We walked to the lake",
      "",
      "and back again.",
      "",
      "",
      "",
      "It took all day.",
      "",
      "Task 1. Complete the sentences. (10 points)",
      "We walked to the __________.",
    ].join("\n");
    const p = parseGeneralTemplate(text).content as { reading: { passages: { title: string; paragraphs: string[] }[] } };
    expect(p.reading.passages[0]).toMatchObject({ title: "A long walk", paragraphs: ["We walked to the lake and back again.", "It took all day."] });
    const letter = parseGeneralTemplate(text.replace("A long walk", "Hi Anna")).content as typeof p;
    expect(letter.reading.passages[0].paragraphs[0]).toBe("Hi Anna");
  });

  it("does not take the article in 'a ___' for a given letter", () => {
    const res = parseGeneralTemplate(["SECTION 4: VOCABULARY (10 points)", "Complete the sentences.", "She has a __________ in her bag.", "He is t __________.", "Answer key", "Section 4: Vocabulary", "1. apple", "2. tired"].join("\n"));
    expect(answersOf(testContentSchema.parse(res.content).vocabulary!.parts[0].groups)).toEqual(["apple", ["tired", "ired"]]);
  });

  it("does not take a hint in brackets for a choice", () => {
    const res = parseGeneralTemplate(
      ["SECTION 3: GRAMMAR (10 points)", "Task 1. Complete the sentences with the correct form of the verbs in brackets.", "They __________ (be going to / visit) Khiva.", "Answer key", "Section 3: Grammar", "1. are going to visit"].join("\n"),
    );
    expect(res.warnings).toEqual([]);
    expect(answersOf(testContentSchema.parse(res.content).grammar!.parts[0].groups)).toEqual(["are going to visit"]);
  });
});

describe("General English importer", () => {
  const r = parseGeneralTemplate(GENERAL_TEMPLATE_SAMPLE);
  const c = testContentSchema.parse(r.content);

  it("imports the sample as a complete, valid test", () => {
    expect(r.warnings).toEqual([]);
    expect(r.notes ?? []).toEqual([]);
    expect(r.title).toBe("Assignment 1 — General English"); // ALL CAPS titles are tidied
    expect(c.format).toBe("general");
    expect(Object.keys(c).filter((k) => k !== "format")).toEqual([
      "listening",
      "reading",
      "grammar",
      "vocabulary",
      "writing",
    ]);
  });

  it("reads points and minutes from the section headings", () => {
    expect(c.listening).toMatchObject({ points: 20, durationMinutes: 15, classroomMode: true });
    expect(c.reading?.durationMinutes).toBe(20);
    expect(c.vocabulary?.durationMinutes).toBe(10);
  });

  it("builds multiple choice and matching from listening", () => {
    const [mcq, matching] = c.listening!.parts.flatMap((p) => p.groups);
    expect(mcq).toMatchObject({ type: "mcq", questions: [{ n: 1, answer: "B" }, { n: 2, answer: "C" }] });
    expect(matching.type).toBe("matching");
    // "Questions 3-5" numbered 1–3 inside the block are renumbered 3–5.
    expect(matching.questions.map((q) => q.n)).toEqual([3, 4, 5]);
    expect(answersOf([matching])).toEqual(["B", "C", "A"]);
  });

  it("keeps the reading passage and its questions", () => {
    const passage = c.reading!.passages[0];
    expect(passage.title).toBe("A New Sports Centre");
    expect(passage.paragraphs[0]).toMatch(/^The new sports centre/);
    expect(answersOf(passage.groups)).toEqual(["A", "B", "Saturday", "behind"]);
  });

  it("turns 'a / b' and tick boxes into two choices", () => {
    const [choose] = c.grammar!.parts.flatMap((p) => p.groups);
    expect(choose.type).toBe("mcq");
    if (choose.type === "mcq") expect(choose.questions[0].options).toEqual(["some", "any"]);
    expect(answersOf([choose])).toEqual(["B", "A"]);

    const tick = c.vocabulary!.parts.flatMap((p) => p.groups)[1];
    expect(tick.type).toBe("mcq");
    if (tick.type === "mcq") expect(tick.questions[0].options).toEqual(["jar", "carton"]);
  });

  it("accepts several answers from the key", () => {
    const gaps = c.grammar!.parts.flatMap((p) => p.groups)[1];
    expect(answersOf([gaps])).toEqual(["went", ["didn't see", "did not see"]]);
  });

  it("reads the writing task, word limit and marking criteria", () => {
    expect(c.writing!.tasks[0]).toMatchObject({ minWords: 70, maxWords: 100 });
    expect(c.writing!.tasks[0].prompt).toMatch(/best holiday/);
    expect(c.writing!.tasks[0].prompt).not.toMatch(/MARKER/);
    expect(c.writing!.rubric).toEqual([
      { name: "Task Achievement", max: 5 },
      { name: "Grammar", max: 5 },
      { name: "Vocabulary and Spelling", max: 5 },
      { name: "Punctuation", max: 5 },
    ]);
  });

  it("reads criteria written as a plain list, even when they are named like sections", () => {
    const list = "Writing criteria.\n1. Task achievement 5 scores\n2. Grammar- 5\n3. Vocabulary and Spelling-5\n4. Punctuation-5\n";
    const text = GENERAL_TEMPLATE_SAMPLE.replace(/MARKER USE ONLY:[\s\S]*?(?=ANSWER KEY)/, `${list}\n`);
    const plain = parseGeneralTemplate(text);
    expect(plain.warnings).toEqual([]);
    const t = testContentSchema.parse(plain.content);
    expect(t.writing!.rubric).toEqual([
      { name: "Task achievement", max: 5 },
      { name: "Grammar", max: 5 },
      { name: "Vocabulary and Spelling", max: 5 },
      { name: "Punctuation", max: 5 },
    ]);
    expect(t.grammar).toEqual(c.grammar);
  });

  it("leaves answers for the editor when the paper has no key", () => {
    const noKey = GENERAL_TEMPLATE_SAMPLE.split("ANSWER KEY")[0];
    const res = parseGeneralTemplate(noKey);
    expect(res.warnings).toEqual([]);
    expect(res.notes?.join(" ")).toMatch(/answer/i);
    // Not valid until the teacher fills in the answer key.
    expect(testContentSchema.safeParse(res.content).success).toBe(false);
  });

  it("takes an '= answer' written after a question", () => {
    const res = parseGeneralTemplate(
      ["SECTION 1. GRAMMAR (20 points)", "1   Complete the sentences.", "1   I ________ (go) home. = went"].join("\n"),
    );
    const g = testContentSchema.parse(res.content).grammar!;
    expect(answersOf(g.parts.flatMap((p) => p.groups))).toEqual(["went"]);
  });

  it("reads options separated by single spaces, as in a scanned (OCR) PDF", () => {
    const ocr = [
      "SECTION 1. LISTENING (20 points)",
      "Questions 1-1. Choose A, B, or C.",
      "1 Sara usually drinks .",
      "A tea B coffee C juice",
      "Questions 2-3. Match each speaker with a sentence.",
      "1 Speaker1 _",
      "2 Speaker2 _",
      "A lost a phone on holiday.",
      "B cooked dinner for the family.",
      "ANSWER KEY",
      "Listening: 1 B, 2 A, 3 B",
    ].join("\n");
    const res = parseGeneralTemplate(ocr);
    expect(res.warnings).toEqual([]);
    const [mcq, matching] = testContentSchema.parse(res.content).listening!.parts.flatMap((p) => p.groups);
    expect(mcq.type === "mcq" && mcq.questions[0].options).toEqual(["tea", "coffee", "juice"]);
    expect(matching.type === "matching" && matching.options.map((o) => o.text)).toEqual([
      "lost a phone on holiday.",
      "cooked dinner for the family.",
    ]);
  });

  it("still keeps sentences that only start with 'A' as text", () => {
    const res = parseGeneralTemplate(
      ["SECTION 1. GRAMMAR (20 points)", "1   Complete the sentences.", "A good example is below.", "1   I ________ home. = went"].join("\n"),
    );
    expect(res.warnings).toEqual([]);
    const g = testContentSchema.parse(res.content).grammar!.parts[0].groups[0];
    expect(g.instructions).toContain("A good example is below.");
  });
});
