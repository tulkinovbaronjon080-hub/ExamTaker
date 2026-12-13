import { describe, expect, it } from "vitest";
import type { Attempt } from "@/db/schema";
import { MESSAGES } from "@/i18n";
import { photoFromDataUrl } from "@/lib/exam-rules";
import { canEmail, emailDue, resultEmail, resultOf } from "@/lib/result-email";
import { SAMPLE_GENERAL, SAMPLE_TEST } from "@/lib/sample-test";
import { testContentSchema } from "@/lib/test-schema";

const general = testContentSchema.parse(SAMPLE_GENERAL);
const ielts = testContentSchema.parse(SAMPLE_TEST);
const points = { listening: 10, reading: 8, grammar: 12, vocabulary: 6, writing: 14.5 };
const attempt = (over: Partial<Attempt> = {}) =>
  ({ id: 7, status: "graded", answers: {}, feedback: { points }, emailed: null, overallBand: null, ...over }) as Attempt;

describe("whose result can be sent", () => {
  const done = { status: "done", at: 1, tries: 1 } as const;
  it("needs a finished result that AI is not about to change", () => {
    expect(resultOf(attempt(), general)).toBe(50.5);
    expect(canEmail(attempt(), general)).toBe(true);
    expect(canEmail(attempt({ status: "submitted" }), general)).toBe(false);
    expect(canEmail(attempt({ feedback: { points: { ...points, writing: undefined } } }), general)).toBe(false);
    expect(canEmail(attempt({ feedback: { points, ai: done, aiAgain: { status: "retry", at: 1, tries: 0 } } }), general)).toBe(false);
    expect(canEmail(attempt({ overallBand: 6.5 }), ielts)).toBe(true);
  });
  it("asks for another email only when the result has changed", () => {
    expect(emailDue(attempt(), general)).toBe(true);
    expect(emailDue(attempt({ emailed: { at: 1, result: 50.5 } }), general)).toBe(false);
    expect(emailDue(attempt({ emailed: { at: 1, result: 44 } }), general)).toBe(true);
  });
});

describe("the email", () => {
  const make = (a: Attempt, showAnswers = true, content = general, m = MESSAGES.uz) =>
    resultEmail({ attempt: a, test: { title: "Test <A>\nB", content, showAnswers }, studentName: "Ali <b>", url: "https://x.uz/r/7", m });

  it("has the scores, answers, writing and comment, with everything typed escaped", () => {
    const a = attempt({
      answers: { G1: "<script>alert(1)</script>", W1: "My holiday\nwas <good>" },
      feedback: { points, writingComment: "Yaxshi & aniq", writingRubric: [4, 3.5, 4, 3] },
    });
    const { subject, html, text } = make(a);
    expect(subject).not.toContain("\n");
    expect(html).toContain("50.5 / 100");
    expect(html).toContain("14.5 / 20");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("Ali <b>");
    expect(html).toContain("My holiday<br>was &lt;good&gt;");
    expect(html).toContain("Yaxshi &amp; aniq");
    expect(html).toContain("https://x.uz/r/7");
    expect(text).toContain("50.5 / 100");
    expect(html).not.toMatch(/undefined|NaN|\{\w+\}/);
  });

  it("gives the correct answers only when the test shows them", () => {
    const question = general.grammar!.parts.flatMap((p) => p.groups).find((g) => g.type === "gap")!.questions[0];
    const key = [question.answer].flat()[0].replace(/&/g, "&amp;").replace(/'/g, "&#39;");
    expect(make(attempt(), true).html).toContain(MESSAGES.uz.results.colCorrect);
    expect(make(attempt(), true).html).toContain(key);
    expect(make(attempt(), false).html).not.toContain(MESSAGES.uz.results.colCorrect);
  });

  it("works for IELTS bands in every language", () => {
    for (const m of Object.values(MESSAGES)) {
      const { html } = make(attempt({ overallBand: 6.5, listeningBand: 7, readingBand: 6, feedback: {} }), true, ielts, m);
      expect(html).toContain("6.5");
      expect(html).not.toMatch(/undefined|NaN/);
    }
  });
});

describe("the photo before the exam", () => {
  it("accepts a JPEG of a sensible size and nothing else", () => {
    const jpeg = "/9j/" + "A".repeat(2000);
    expect(photoFromDataUrl("data:image/jpeg;base64," + jpeg)).toBe(jpeg);
    expect(photoFromDataUrl("data:image/png;base64," + jpeg)).toBeNull();
    expect(photoFromDataUrl("data:image/jpeg;base64,PHN2Zz4=" + "A".repeat(2000))).toBeNull();
    expect(photoFromDataUrl("data:image/jpeg;base64,/9j/AAAA")).toBeNull();
    expect(photoFromDataUrl("data:image/jpeg;base64,/9j/" + "A".repeat(700_000))).toBeNull();
    expect(photoFromDataUrl(undefined)).toBeNull();
  });
});
