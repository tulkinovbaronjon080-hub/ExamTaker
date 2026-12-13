import { describe, expect, it } from "vitest";
import { SAMPLE_GENERAL, SAMPLE_TEST } from "@/lib/sample-test";
import {
  answerInSentence,
  autoPoints,
  countWords,
  DEFAULT_RUBRIC,
  formatPoints,
  generalSections,
  generalTotal,
  includedSkills,
  listeningBand,
  markGroups,
  markListening,
  markReading,
  markSection,
  markedRubric,
  marksAreCurrent,
  needsTeacher,
  normalizeAnswer,
  overallBand,
  overallFor,
  readingBand,
  roundToHalf,
  taskBand,
  writingBand,
  writingRubric,
} from "@/lib/scoring";
import { type QuestionGroup, testContentSchema } from "@/lib/test-schema";

const ielts = testContentSchema.parse(SAMPLE_TEST);
const general = testContentSchema.parse(SAMPLE_GENERAL);

describe("normalizeAnswer", () => {
  it("ignores case, extra spaces and a final full stop", () => {
    expect(normalizeAnswer("  The   Library. ")).toBe("the library");
    expect(normalizeAnswer("Yes!")).toBe("yes");
  });
  it("treats curly and straight apostrophes the same", () => {
    expect(normalizeAnswer("didn’t see")).toBe("didn't see");
  });
});

describe("markGroups", () => {
  const groups: QuestionGroup[] = [
    {
      type: "gap",
      instructions: "",
      questions: [
        { n: 2, prompt: "Phone ___", answer: ["07700 918456"] },
        { n: 1, prompt: "Surname ___", answer: "Pemberton" },
      ],
    },
    {
      type: "mcq",
      instructions: "",
      questions: [{ n: 3, prompt: "Day?", options: ["Mon", "Tue"], answer: "B" }],
    },
    {
      type: "matching",
      instructions: "",
      options: [
        { key: "A", text: "a" },
        { key: "B", text: "b" },
      ],
      questions: [{ n: 4, prompt: "Speaker 1", answer: "A" }],
    },
  ];

  it("marks typed answers loosely and sorts by question number", () => {
    const marked = markGroups("L", groups, { L1: " pemberton ", L2: "07700-918456", L3: "b", L4: "B" });
    expect(marked.map((m) => m.n)).toEqual([1, 2, 3, 4]);
    expect(marked.map((m) => m.isCorrect)).toEqual([true, true, true, false]);
    expect(marked[0]).toMatchObject({ key: "L1", correct: "Pemberton" });
  });

  it("never accepts an empty answer", () => {
    expect(markGroups("L", groups, {}).every((m) => !m.isCorrect)).toBe(true);
  });

  it("shows every accepted answer", () => {
    const g: QuestionGroup = { type: "gap", instructions: "", questions: [{ n: 1, prompt: "x", answer: ["colour", "color"] }] };
    expect(markGroups("R", [g], { R1: "Color" })[0]).toMatchObject({ isCorrect: true, correct: "colour / color" });
  });
});

describe("a sentence instead of the missing words", () => {
  const live = "My cousins ___ (live) in France. Now they live in Singapore.";
  const tyler = "What time ___ Tyler ___ (arrive)?";
  const tylerKey = ["did arrive", "did...arrive", "did", "arrive"];
  const born = "He ...... born in Argentina, he ...... born in Hungary. (be not, be)";
  const yes: [string, string[], string][] = [
    ["My cousins lived in France.", ["lived"], live],
    ["My cousins lived (live) in France. Now they live in Singapore.", ["lived"], live],
    ["I didn’t visit the church", ["didn't visit"], "I ___ (not visit) the church."],
    ["I didn`t visit the church", ["didn't visit"], "I ___ (not visit) the church."],
    ["What time did Tyler arrive?", tylerKey, tyler],
    ["They went by car", ["went"], "They ..... by car (go)."],
    ["They went by car", ["went"], "___ (they / go / by car)"],
    ["We felt tired yesterday evening", ["felt"], "tired / felt / we / yesterday evening"],
    ["He was not born in Argentina, he was born in Hungary", ["was", "wasn't"], born],
    ["I did not cook yesterday, I ordered from the cafe nearby", ["didn't cook", "ordered"], "I....... cook yesterday, I ........ from the cafe nearby. (not do, order)"],
    ["more tired", ["more"], "She’s _______________ (tired) in her new job than in her old job."],
    ["Her tablet is more expensive than mine", ["more"], "Her tablet is _______________ (expensive) than mine."],
    ["There isn't a swimming pool in the garden.", ["There is not a swimming pool in the garden"], "swimming pool in the garden (–)"],
    ["Bethany buys a lot of vegetables", ["a lot of"], "Bethany buys many / a lot of vegetables. She’s very healthy."],
  ];
  it.each(yes)("accepts %s", (given, key, prompt) => expect(answerInSentence(given, key, prompt)).toBe(true));

  const no: [string, string[], string][] = [
    ["My cousins live in France", ["lived"], live],
    ["Pia and Sophie chat chatted for hours", ["chatted"], "Pia and Sophie ___ (chat) for hours."],
    ["She is not a doctor", ["is"], "She ___ a doctor."],
    ["She isn't a doctor", ["is"], "She ___ a doctor."],
    ["She has the dog and a cat", ["a"], "She has ___ dog and a cat."],
    ["What time does Tyler arrive?", tylerKey, tyler],
    ["What time Tyler arrived did?", tylerKey, tyler],
    ["There is a swimming pool in the garden", ["There is not a swimming pool in the garden"], "swimming pool in the garden (–)"],
    ["She's tireder in her new job", ["more"], "She’s _______________ (tired) in her new job than in her old job."],
    ["", ["lived"], live],
  ];
  it.each(no)("refuses %s", (given, key, prompt) => expect(answerInSentence(given, key, prompt)).toBe(false));

  it("is only for Grammar", () => {
    const part = { durationMinutes: 5, parts: [{ title: "", groups: [{ type: "gap", instructions: "", questions: [{ n: 1, prompt: live, answer: "lived" }] }] }] };
    const c = testContentSchema.parse({ format: "general", grammar: part, vocabulary: part });
    const text = "My cousins lived in France";
    expect(markSection(c, "grammar", { G1: text })![0].isCorrect).toBe(true);
    expect(markSection(c, "vocabulary", { V1: text })![0].isCorrect).toBe(false);
  });
});

describe("section marking", () => {
  it("returns null for sections the test does not have", () => {
    expect(markListening(testContentSchema.parse({ writing: ielts.writing }), {})).toBeNull();
    expect(markReading(testContentSchema.parse({ writing: ielts.writing }), {})).toBeNull();
    expect(markSection(ielts, "grammar", {})).toBeNull();
  });
  it("marks every question of a section", () => {
    const n = ielts.listening!.parts.flatMap((p) => p.groups).reduce((s, g) => s + g.questions.length, 0);
    expect(markListening(ielts, {})).toHaveLength(n);
    expect(markSection(general, "grammar", {})?.length).toBeGreaterThan(0);
  });
});

describe("IELTS bands", () => {
  it("converts listening raw scores with the official table", () => {
    expect(listeningBand(40, 40)).toBe(9);
    expect(listeningBand(30, 40)).toBe(7);
    expect(listeningBand(23, 40)).toBe(6);
    expect(listeningBand(0, 40)).toBe(0);
  });
  it("converts academic reading raw scores", () => {
    expect(readingBand(33, 40)).toBe(7.5);
    expect(readingBand(27, 40)).toBe(6.5);
    expect(readingBand(15, 40)).toBe(5);
  });
  it("scales tests with fewer than 40 questions", () => {
    expect(listeningBand(10, 10)).toBe(9); // 40/40
    expect(listeningBand(5, 10)).toBe(5.5); // 20/40
    expect(readingBand(1, 0)).toBe(0);
  });
  it("rounds to the nearest half band, .25 and .75 up", () => {
    expect(roundToHalf(6.25)).toBe(6.5);
    expect(roundToHalf(6.75)).toBe(7);
    expect(roundToHalf(6.125)).toBe(6);
  });
  it("rounds a writing task down to the half band", () => {
    expect(taskBand({ ta: 6, cc: 6, lr: 7, gra: 6 })).toBe(6); // 6.25
    expect(taskBand({ ta: 7, cc: 6, lr: 7, gra: 6 })).toBe(6.5);
  });
  it("counts Task 2 twice", () => {
    const t1 = { ta: 6, cc: 6, lr: 6, gra: 6 };
    const t2 = { ta: 7, cc: 7, lr: 7, gra: 7 };
    expect(writingBand(t1, t2)).toBe(6.5); // (6 + 14) / 3 = 6.67 → nearest half band
    expect(writingBand(undefined, t2)).toBe(7);
    expect(writingBand(t1)).toBe(6);
    expect(writingBand()).toBeNull();
  });
  it("needs every skill for the overall band", () => {
    expect(overallBand([6, 6.5, 6, 7])).toBe(6.5); // 6.375
    expect(overallBand([6, null])).toBeNull();
    expect(overallBand([])).toBeNull();
  });
  it("uses only the skills in the test", () => {
    const lr = testContentSchema.parse({ listening: ielts.listening, reading: ielts.reading });
    expect(includedSkills(lr)).toEqual({ listening: true, reading: true, writing: false, speaking: false });
    expect(overallFor(lr, { listeningBand: 6, readingBand: 7, writingBand: null, speakingBand: null })).toBe(6.5);
    expect(needsTeacher(lr)).toBe(false);
    expect(needsTeacher(ielts)).toBe(true);
  });
});

describe("General English points", () => {
  it("lists sections in exam order with their points", () => {
    const sections = generalSections(general);
    expect(sections.map((s) => s.key)).toEqual(["listening", "reading", "grammar", "vocabulary", "writing"]);
    expect(sections.every((s) => s.max === 20)).toBe(true);
  });

  it("keeps old scores under the criteria they were given for", () => {
    const old = [{ name: "Organization", max: 5 }];
    expect(markedRubric(general, { writingRubric: [4], writingCriteria: old })).toEqual(old);
    expect(marksAreCurrent(general, { writingRubric: [4], writingCriteria: old })).toBe(false);
    expect(marksAreCurrent(general, { writingCriteria: writingRubric(general) })).toBe(true);
  });

  it("uses the default rubric when the test has none", () => {
    const noRubric = testContentSchema.parse({ ...SAMPLE_GENERAL, writing: { ...SAMPLE_GENERAL.writing, rubric: undefined } });
    expect(writingRubric(noRubric)).toEqual(DEFAULT_RUBRIC);
  });

  it("shares a section's points between its questions", () => {
    const answers: Record<string, string> = {};
    const marked = markSection(general, "grammar", {})!;
    // Answer the first half of the grammar questions correctly.
    const half = Math.floor(marked.length / 2);
    for (const m of marked.slice(0, half)) answers[m.key] = m.correct.split(" / ")[0];
    const points = autoPoints(general, answers);
    expect(points.grammar).toBe(Math.round((half / marked.length) * 20 * 10) / 10);
    expect(points.listening).toBe(0);
    expect(points.writing).toBeUndefined();
  });

  it("has no total until writing is marked", () => {
    const auto = autoPoints(general, {});
    expect(generalTotal(general, auto)).toEqual({ total: null, max: 100 });
    expect(generalTotal(general, { ...auto, writing: 16 })).toEqual({ total: 16, max: 100 });
  });

  it("respects custom section points", () => {
    const c = testContentSchema.parse({ ...SAMPLE_GENERAL, listening: { ...SAMPLE_GENERAL.listening, points: 30 } });
    expect(generalSections(c)[0]).toEqual({ key: "listening", max: 30 });
    expect(generalTotal(c, {}).max).toBe(110);
  });
});

describe("small helpers", () => {
  it("formats points", () => {
    expect(formatPoints(18)).toBe("18");
    expect(formatPoints(17.5)).toBe("17.5");
  });
  it("counts words", () => {
    expect(countWords("  Last summer   I went\nto Samarkand. ")).toBe(6);
    expect(countWords("   ")).toBe(0);
  });
});

describe("a key with one piece per blank", () => {
  const order = "I....... cook yesterday, I ........ from the cafe nearby. (not do, order)";
  const born = "He ...... born in Argentina, he ...... born in Hungary. (be not, be)";
  const mark = (prompt: string, answer: string[], given: string, sentences = true) =>
    markGroups("G", [{ type: "gap", questions: [{ n: 1, prompt, answer }] } as never], { G1: given }, sentences)[0].isCorrect;

  it.each(["did not, ordered", "didn't ordered", "didn't / ordered", "didn't cook, ordered", "I didn't cook yesterday, I ordered from the cafe nearby."])(
    "accepts %s",
    (given) => {
      expect(mark(order, ["didn't", "ordered"], given)).toBe(true);
      expect(mark(order, ["didn't", "did not", "ordered"], given)).toBe(true);
    },
  );
  it.each(["didn't", "ordered", "didn't, order", "I didn't cook yesterday, I order from the cafe", "don't, ordered", "did, ordered"])("refuses %s", (given) =>
    expect(mark(order, ["didn't", "ordered"], given)).toBe(false),
  );

  it("does not mind a key that lists the pieces the other way round", () => {
    for (const given of ["wasn't, was", "was not / was", "He wasn't born in Argentina, he was born in Hungary"])
      expect(mark(born, ["was", "wasn't"], given)).toBe(true);
    for (const given of ["was", "wasn't", "was, was", "wasn't, wasn't"]) expect(mark(born, ["was", "wasn't"], given)).toBe(false);
  });

  it("leaves other keys alone: whole answers, spellings of one answer, one blank, other sections", () => {
    const time = "What time ___ Tyler ___ (arrive)?";
    expect(mark(time, ["did arrive", "did...arrive", "did", "arrive"], "What time did Tyler arrive")).toBe(true);
    expect(mark("They ___ ___ there.", ["weren't", "were not"], "weren't")).toBe(true);
    expect(mark("I ___ (not see) it.", ["didn't see", "did not see"], "did not see")).toBe(true);
    expect(mark(order, ["didn't", "ordered"], "ordered", false)).toBe(true);
  });
});
