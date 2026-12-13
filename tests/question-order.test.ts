import { describe, expect, it } from "vitest";
import { asSeen, shownNumbers, shuffleGroup } from "@/lib/question-order";
import { testContentSchema } from "@/lib/test-schema";

const gap = (from: number, count: number, title?: string) => ({
  type: "gap" as const,
  title,
  questions: Array.from({ length: count }, (_, i) => ({ n: from + i, prompt: `Question ${from + i} ___`, answer: `a${from + i}` })),
});
const content = testContentSchema.parse({
  format: "general",
  grammar: { durationMinutes: 10, parts: [{ title: "", groups: [gap(1, 6), gap(7, 4)] }] },
});

describe("each student's own order of questions", () => {
  it("keeps every question, inside its group, the same on every load", () => {
    const order = shuffleGroup(42, "G", gap(7, 4)).questions.map((q) => q.n);
    expect([...order].sort((a, b) => a - b)).toEqual([7, 8, 9, 10]);
    expect(shuffleGroup(42, "G", gap(7, 4)).questions.map((q) => q.n)).toEqual(order);
  });

  it("differs between students", () => {
    const orders = new Set(Array.from({ length: 30 }, (_, id) => shuffleGroup(id, "G", gap(1, 6)).questions.map((q) => q.n).join()));
    expect(orders.size).toBeGreaterThan(20);
  });

  it("leaves a group with a heading alone: it is one text or form", () => {
    expect(shuffleGroup(42, "G", gap(1, 6, "Booking form")).questions.map((q) => q.n)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("numbers the questions from the top, so the page reads 1, 2, 3 …", () => {
    const shown = shownNumbers(content, "grammar", { id: 42, shuffleQuestions: true })!;
    const onPage = content.grammar!.parts[0].groups.flatMap((g) => shuffleGroup(42, "G", g).questions.map((q) => shown[q.n]));
    expect(onPage).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("leaves attempts that began without it, and other sections, as they are", () => {
    expect(shownNumbers(content, "grammar", { id: 42, shuffleQuestions: null })).toBeNull();
    expect(shownNumbers(content, "reading", { id: 42, shuffleQuestions: true })).toBeNull();
  });

  it("shows a result with the numbers the student saw", () => {
    const marked = [{ n: 1, given: "x" }, { n: 2, given: "y" }, { n: 3, given: "z" }];
    expect(asSeen(marked, { 1: 3, 2: 1, 3: 2 })).toEqual([{ n: 1, given: "y" }, { n: 2, given: "z" }, { n: 3, given: "x" }]);
    expect(asSeen(marked, null)).toBe(marked);
  });
});
