import { describe, expect, it } from "vitest";
import { SAMPLE_SPEAKING, SAMPLE_TEST } from "@/lib/sample-test";
import { minutesIn, parseTestTemplate, splitAnswers, testToTemplate } from "@/lib/import/template";
import { testContentSchema } from "@/lib/test-schema";

describe("IELTS Word/PDF template", () => {
  it("round-trips the sample test: template text → parser → the same test", () => {
    const original = testContentSchema.parse({ ...SAMPLE_TEST, speaking: SAMPLE_SPEAKING });
    const { content, warnings } = parseTestTemplate(testToTemplate(original as Record<string, unknown>));
    expect(warnings).toEqual([]);
    expect(testContentSchema.parse(content)).toEqual(original);
  });

  it("reads the title, times, answers and question types", () => {
    const text = [
      "A1 Midterm — Group 101",
      "LISTENING (25 minutes)",
      "Classroom: yes",
      "PART 1: At the library",
      "Questions 1-2",
      "Complete the notes. Write ONE WORD.",
      "1. Opening day: ______ = Monday",
      "2. Colour of the card: ______ = colour / color",
      "Questions 3-4",
      "3. What time does it close?",
      "A) 6 pm",
      "B) 7 pm *",
      "4. Where is the café?",
      "A. Upstairs",
      "B. Downstairs",
      "Answer: A",
      "READING (40 min)",
      "PASSAGE 1: Bees",
      "Bees live in large groups called colonies.",
      "Questions 1-2",
      "1. Bees live alone. = FALSE",
      "2. Bees make honey in winter. = NOT GIVEN",
    ].join("\n");
    const r = parseTestTemplate(text);
    expect(r.warnings).toEqual([]);
    expect(r.title).toBe("A1 Midterm — Group 101");
    const c = testContentSchema.parse(r.content);
    expect(c.listening?.durationMinutes).toBe(25);
    expect(c.listening?.classroomMode).toBe(true);
    expect(c.reading?.durationMinutes).toBe(40);
    const [gap, mcq] = c.listening!.parts[0].groups;
    expect(gap).toMatchObject({ type: "gap", questions: [{ answer: "Monday" }, { answer: ["colour", "color"] }] });
    expect(mcq).toMatchObject({ type: "mcq", questions: [{ answer: "B" }, { answer: "A" }] });
    expect(c.reading!.passages[0].groups[0].type).toBe("tfng");
  });

  it("does not take ordinary sentences for section headings", () => {
    const r = parseTestTemplate("READING\nPASSAGE 1: Hobbies\nReading is fun for many people.\nQuestions 1\n1. People like reading. = TRUE");
    const c = testContentSchema.parse(r.content);
    expect(c.reading!.passages[0].paragraphs).toContain("Reading is fun for many people.");
  });

  it("reports problems with line numbers", () => {
    const r = parseTestTemplate("LISTENING\nPART 1\nQuestions 1-2\n1. Name ___");
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(r.warnings.join(" ")).toMatch(/line \d+/i);
  });

  it("splits accepted answers and finds minutes", () => {
    expect(splitAnswers("07700 918456 / 07700918456")).toEqual(["07700 918456", "07700918456"]);
    expect(splitAnswers("five OR 5")).toEqual(["five", "5"]);
    expect(splitAnswers("Monday")).toBe("Monday");
    expect(minutesIn("Reading (60 min)")).toBe(60);
    expect(minutesIn("Writing (45 daqiqa)")).toBe(45);
    expect(minutesIn("Writing")).toBeNull();
  });
});
