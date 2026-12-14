/**
 * Builds the downloadable Word templates (public/templates/ielts-test-template.docx and
 * general-english-template.docx)
 * from the sample test, so the example in it always imports correctly.
 * Run with: npm run make:template
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Document, Packer, Paragraph, Tab, TextRun } from "docx";
import { EDUCATION_TEMPLATE_NOTES, EDUCATION_TEMPLATE_SAMPLE } from "../src/lib/import/education";
import { ACADEMIC_TEMPLATE_NOTES, ACADEMIC_TEMPLATE_SAMPLE, GENERAL_TEMPLATE_NOTES, GENERAL_TEMPLATE_SAMPLE } from "../src/lib/import/general";
import { TEMPLATE_NOTES, testToTemplate } from "../src/lib/import/template";
import { SAMPLE_SPEAKING, SAMPLE_TEST } from "../src/lib/sample-test";
import { testContentSchema } from "../src/lib/test-schema";

const content = testContentSchema.parse({ ...SAMPLE_TEST, speaking: SAMPLE_SPEAKING });
const lines = [...TEMPLATE_NOTES, "", ...testToTemplate(content as Record<string, unknown>).split("\n")];

function paragraph(line: string): Paragraph {
  if (line.startsWith("#")) {
    return new Paragraph({ children: [new TextRun({ text: line, italics: true, color: "7A7A7A", size: 18 })] });
  }
  if (/^(LISTENING|READING|WRITING|SPEAKING)\b/.test(line)) {
    return new Paragraph({
      spacing: { before: 360, after: 120 },
      children: [new TextRun({ text: line, bold: true, size: 32, color: "1E3A8A" })],
    });
  }
  if (/^(PART|PASSAGE|TASK)\s+\d/.test(line)) {
    return new Paragraph({ spacing: { before: 240 }, children: [new TextRun({ text: line, bold: true, size: 26 })] });
  }
  if (/^Questions?\s+\d/.test(line)) {
    return new Paragraph({ spacing: { before: 160 }, children: [new TextRun({ text: line, bold: true })] });
  }
  if (/^(Audio|Classroom|Title|Options title|Subtitle|Min words|Image|Preparation|Answer time):/.test(line)) {
    return new Paragraph({ children: [new TextRun({ text: line, color: "6D28D9" })] });
  }
  if (/^(SECTION\s+\d|\d-qism)/.test(line)) {
    return new Paragraph({
      spacing: { before: 360, after: 120 },
      children: [new TextRun({ text: line, bold: true, size: 28, color: "1E3A8A" })],
    });
  }
  if (/^(ANSWER KEY|JAVOBLAR KALITI|MARKER USE ONLY)/.test(line)) {
    return new Paragraph({ spacing: { before: 360 }, children: [new TextRun({ text: line, bold: true, color: "B91C1C" })] });
  }
  // Real Word tabs, so options like "A  tea<tab>B  coffee" stay on one line as in a printed test.
  const pieces = line.split("\t");
  return new Paragraph({
    children: [new TextRun({ children: pieces.flatMap((p, i) => (i === 0 ? [p] : [new Tab(), p])) })],
  });
}

function write(file: string, title: string, lines: string[]) {
  const doc = new Document({
    creator: "English Exam Platform",
    title,
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ children: lines.filter((l, i) => l !== "" || lines[i - 1] !== "").map(paragraph) }],
  });
  const out = path.join(process.cwd(), "public", "templates", file);
  mkdirSync(path.dirname(out), { recursive: true });
  return Packer.toBuffer(doc).then((buf) => {
    writeFileSync(out, buf);
    console.log(`✓ wrote ${path.relative(process.cwd(), out)} (${buf.length} bytes)`);
  });
}

void write("ielts-test-template.docx", "IELTS test template", lines);
void write("general-english-template.docx", "General English test template", [
  ...GENERAL_TEMPLATE_NOTES,
  "",
  ...GENERAL_TEMPLATE_SAMPLE.split("\n"),
]);
void write("academic-english-template.docx", "Academic English test template", [
  ...ACADEMIC_TEMPLATE_NOTES,
  "",
  ...ACADEMIC_TEMPLATE_SAMPLE.split("\n"),
]);
void write("education-society-template.docx", "Education Society exam template", [
  ...EDUCATION_TEMPLATE_NOTES,
  "",
  ...EDUCATION_TEMPLATE_SAMPLE.split("\n"),
]);
