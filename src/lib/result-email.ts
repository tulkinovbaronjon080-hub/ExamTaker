import { sectionNames } from "@/i18n/sections";
import type { Attempt, Test } from "@/db/schema";
import type { Messages } from "@/i18n";
import { fmt } from "@/i18n/fmt";
import { aiProgress } from "./ai-grading-core";
import { asSeen, shownNumbers } from "./question-order";
import { formatPoints, generalSections, generalTotal, markedRubric, markSection, usesPoints } from "./scoring";
import { QUESTION_SECTIONS, type TestContent } from "./test-schema";

/** The result as one number: total points, or the overall band. Null while something is not marked. */
export function resultOf(attempt: Attempt, content: TestContent): number | null {
  return usesPoints(content) ? generalTotal(content, attempt.feedback.points ?? {}).total : attempt.overallBand;
}

/** The result is final enough to send: marked, and AI is not about to change it. */
export function canEmail(attempt: Attempt, content: TestContent): boolean {
  return attempt.status === "graded" && resultOf(attempt, content) != null && aiProgress(attempt, content) == null;
}

/** Not sent yet, or the result has changed since it was sent. */
export function emailDue(attempt: Attempt, content: TestContent): boolean {
  return canEmail(attempt, content) && (!attempt.emailed || attempt.emailed.result !== resultOf(attempt, content));
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const multiline = (s: string) => esc(s).replace(/\r?\n/g, "<br>");

const CELL = "padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top;font-size:14px";
const HEAD = `${CELL};color:#475569;font-size:12px`;
const H2 = "margin:28px 0 8px;font-size:16px;color:#0f172a";
const BOX = "background:#f8fafc;border-radius:8px;padding:14px;font-size:14px;line-height:1.6";

/**
 * A student's result as an email: scores, the teacher's or AI's comment, every answer (right or wrong) and the
 * writing. The correct answers are added only when the test shows them to students.
 * Styles are inline and the layout is tables, because mail programs ignore the rest.
 */
export function resultEmail({
  attempt,
  test,
  studentName,
  url,
  m,
}: {
  attempt: Attempt;
  test: Pick<Test, "title" | "content" | "showAnswers">;
  studentName: string;
  /** The result page on the site. */
  url: string;
  m: Messages;
}): { subject: string; html: string; text: string } {
  const { content } = test;
  const { email: t, results: r } = m;
  const L = sectionNames(m.common, content.format);
  const fb = attempt.feedback;
  const points = usesPoints(content);
  const byAi = fb.ai?.status === "done";

  const result = resultOf(attempt, content);
  const total = points
    ? `${result == null ? "—" : formatPoints(result)} / ${formatPoints(generalTotal(content, {}).max)}`
    : (result?.toFixed(1) ?? "—");
  const band = (v: number | null) => v?.toFixed(1) ?? "—";
  const rows: [string, string][] = points
    ? generalSections(content).map((s) => [L[s.key], `${fb.points?.[s.key] == null ? "—" : formatPoints(fb.points[s.key]!)} / ${formatPoints(s.max)}`])
    : [
        ...(content.listening ? [[L.listening, band(attempt.listeningBand)] as [string, string]] : []),
        ...(content.reading ? [[L.reading, band(attempt.readingBand)] as [string, string]] : []),
        ...(content.writing ? [[L.writing, band(attempt.writingBand)] as [string, string]] : []),
        ...(content.speaking ? [[L.speaking, band(attempt.speakingBand)] as [string, string]] : []),
      ];
  const criteria: [string, string][] =
    points && content.writing && fb.writingRubric
      ? markedRubric(content, fb).map((c, i) => [c.name, `${fb.writingRubric![i] ?? "—"} / ${c.max}`])
      : [];

  const scoreTable = (list: [string, string][]) =>
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${list
      .map(([k, v]) => `<tr><td style="${CELL}">${esc(k)}</td><td style="${CELL};text-align:right;font-weight:bold;white-space:nowrap">${esc(v)}</td></tr>`)
      .join("")}</table>`;

  const answers = QUESTION_SECTIONS.flatMap((s) => {
    const inTest = markSection(content, s, attempt.answers);
    if (!inTest?.length) return [];
    const marked = asSeen(inTest, shownNumbers(content, s, attempt));
    const right = marked.filter((q) => q.isCorrect).length;
    return [
      `<h2 style="${H2}">${esc(fmt(m.attempt.answers, { section: L[s] }))} · ${esc(fmt(r.correctOf, { c: right, t: marked.length }))}</h2>
<table width="100%" cellspacing="0" cellpadding="0"><tr><th style="${HEAD}">#</th><th style="${HEAD}">${esc(r.colAnswer)}</th>${
        test.showAnswers ? `<th style="${HEAD}">${esc(r.colCorrect)}</th>` : ""
      }</tr>${marked
        .map(
          (q) =>
            `<tr><td style="${CELL};font-weight:bold">${q.n}</td><td style="${CELL};color:${q.isCorrect ? "#047857" : "#b91c1c"}">${q.isCorrect ? "✓" : "✗"} ${
              q.given ? esc(q.given) : `<em>${esc(m.common.blank)}</em>`
            }</td>${test.showAnswers ? `<td style="${CELL};color:#475569">${esc(q.correct)}</td>` : ""}</tr>`,
        )
        .join("")}</table>`,
    ];
  });

  const comments = [
    fb.writingComment && ([L.writing, fb.writingComment] as const),
    fb.speakingComment && ([L.speaking, fb.speakingComment] as const),
  ].filter((c): c is readonly [string, string] => Boolean(c));
  const writing = (content.writing?.tasks ?? []).map((_, i) => {
    const text = attempt.answers[`W${i + 1}`] ?? "";
    return `<h2 style="${H2}">${esc(content.format === "education" ? `${L.writing} ${i + 1}` : fmt(r.writingTask, { n: i + 1 }))}</h2><div style="${BOX}">${text.trim() ? multiline(text) : `<em>${esc(r.noAnswer)}</em>`}</div>`;
  });

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px 12px;background:#eef0f3;font-family:Arial,Helvetica,sans-serif;color:#1e293b">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border-radius:12px"><tr><td style="padding:28px 24px">
<p style="margin:0;font-size:14px;color:#475569">English Exam Platform</p>
<h1 style="margin:6px 0 18px;font-size:20px;color:#0f172a">${esc(test.title)}</h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.6">${esc(fmt(t.greeting, { name: studentName }))}<br>${esc(t.intro)}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="background:#0f172a;border-radius:10px;padding:16px 20px;color:#ffffff"><span style="font-size:13px;color:#cbd5e1">${esc(points ? r.totalScore : r.overallBand)}</span><br><span style="font-size:30px;font-weight:bold">${esc(total)}</span></td></tr></table>
<div style="margin-top:12px">${scoreTable(rows)}</div>
${criteria.length ? `<h2 style="${H2}">${esc(L.writing)}</h2>${scoreTable(criteria)}` : ""}
${comments.length ? `<h2 style="${H2}">${esc(byAi ? r.aiFeedback : r.teacherFeedback)}</h2>` : ""}
${comments.map(([k, c]) => `<div style="${BOX};margin-top:8px">${comments.length > 1 ? `<strong>${esc(k)}</strong><br>` : ""}${multiline(c)}</div>`).join("")}
${byAi ? `<p style="font-size:13px;color:#475569">${esc(r.aiNote)}</p>` : ""}
${answers.join("\n")}
${writing.join("\n")}
<p style="margin:28px 0 0"><a href="${esc(url)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 20px;border-radius:8px">${esc(t.open)}</a></p>
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.6;color:#475569">${esc(t.footer)}</p>
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    fmt(t.greeting, { name: studentName }),
    t.intro,
    "",
    test.title,
    `${points ? r.totalScore : r.overallBand}: ${total}`,
    ...[...rows, ...criteria].map(([k, v]) => `${k}: ${v}`),
    ...comments.flatMap(([k, c]) => ["", k, c]),
    "",
    `${t.open}: ${url}`,
    "",
    t.footer,
  ].join("\n");

  return { subject: fmt(t.subject, { test: test.title }).replace(/[\r\n]+/g, " "), html, text };
}
