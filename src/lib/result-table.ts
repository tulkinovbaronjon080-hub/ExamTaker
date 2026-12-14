import { ATTEMPT_STATUSES, type Attempt, type AttemptStatus } from "@/db/schema";
import { generalSections, generalTotal, includedSkills, usesPoints } from "./scoring";
import type { TestContent } from "./test-schema";
import { dayIn, startOfDay } from "./time";

/* ------------------------------------------------------------------ */
/* Filters shared by the Submissions page and the Excel export.         */
/* ------------------------------------------------------------------ */

export type ResultFilters = {
  status: AttemptStatus | null;
  testId: number | null;
  /** Tests of this subject only. */
  subject: string | null;
  /** Students of this group only. */
  group: string | null;
  /** Inclusive, in the platform's time zone: start of the "from" day … end of the "to" day. */
  from: Date | null;
  to: Date | null;
};

type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** "2026-12-05" → year, month (1–12) and day, or null when it is not a real date. */
function dayParts(value: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return new Date(Date.UTC(y, mo - 1, d)).getUTCMonth() === mo - 1 ? [y, mo, d] : null;
}

/** "2026-12-05" → that day at 00:00 in the platform's time zone (null when not a real date). */
export function parseDay(value: string): Date | null {
  const p = dayParts(value);
  return p ? startOfDay(...p) : null;
}

/** The last millisecond of that day in the platform's time zone. */
function endOfDay(value: string): Date | null {
  const p = dayParts(value);
  return p ? new Date(startOfDay(p[0], p[1], p[2] + 1).getTime() - 1) : null;
}

/** Filters from the query string. "day=2026-12-05" is short for from=to=that day. */
export function parseResultFilters(params: Params): ResultFilters {
  const status = one(params.status);
  const testId = Number(one(params.test));
  const day = dayParts(one(params.day)) ? one(params.day) : null;
  return {
    status: (ATTEMPT_STATUSES as readonly string[]).includes(status) ? (status as AttemptStatus) : null,
    testId: Number.isInteger(testId) && testId > 0 ? testId : null,
    subject: one(params.subject).trim().slice(0, 60) || null,
    group: one(params.group).trim().slice(0, 40) || null,
    from: parseDay(day ?? one(params.from)),
    to: endOfDay(day ?? one(params.to)),
  };
}

/** "2026-12-05" for a date input: the day in the platform's time zone. */
export function dayValue(d: Date | null): string {
  return d ? dayIn(d) : "";
}

/** The single day the filters cover ("2026-12-05"), or null when they cover a range or no dates. */
export function singleDay(f: ResultFilters): string | null {
  if (!f.from || !f.to) return null;
  const day = dayValue(f.from);
  return dayValue(f.to) === day ? day : null;
}

/** The same filters as a query string (for links and the export URL). */
export function filtersToQuery(f: ResultFilters, overrides: Partial<ResultFilters> = {}): string {
  const v = { ...f, ...overrides };
  const q = new URLSearchParams();
  if (v.status) q.set("status", v.status);
  if (v.testId) q.set("test", String(v.testId));
  if (v.subject) q.set("subject", v.subject);
  if (v.group) q.set("group", v.group);
  if (v.from) q.set("from", dayValue(v.from));
  if (v.to) q.set("to", dayValue(v.to));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/* ------------------------------------------------------------------ */
/* One results sheet per test.                                          */
/* ------------------------------------------------------------------ */

export const STATUS_LABEL: Record<AttemptStatus, string> = {
  in_progress: "In progress",
  submitted: "Awaiting grading",
  graded: "Graded",
};

const EDUCATION_LABEL: Record<string, string> = { vocabulary: "Words", mcq: "Test", writing: "Reflection" };
const SECTION_LABEL: Record<string, string> = {
  listening: "Listening",
  reading: "Reading",
  grammar: "Grammar",
  vocabulary: "Vocabulary",
  mcq: "Multiple Choice",
  writing: "Writing",
  speaking: "Speaking",
};

export type ResultRow = { attempt: Attempt; studentName: string; studentLogin: string; studentGroup?: string | null };
export type Cell = string | number | Date | null;
export type Column = { header: string; width: number; kind: "text" | "date" | "number" | "band" | "percent" };
export type ResultTable = { columns: Column[]; rows: Cell[][] };

const BASE: Column[] = [
  { header: "Student", width: 26, kind: "text" },
  { header: "Student ID / email", width: 28, kind: "text" },
  { header: "Group", width: 12, kind: "text" },
  { header: "Started", width: 17, kind: "date" },
  { header: "Submitted", width: 17, kind: "date" },
  { header: "Status", width: 17, kind: "text" },
  { header: "Left the exam page", width: 12, kind: "number" },
];

const baseCells = (r: ResultRow): Cell[] => [
  r.studentName,
  r.studentLogin,
  r.studentGroup ?? null,
  r.attempt.startedAt,
  r.attempt.submittedAt,
  STATUS_LABEL[r.attempt.status],
  r.attempt.leftCount ?? 0,
];

/**
 * Columns and rows for one test. IELTS: correct answers and bands per skill + overall.
 * General English: points per section, total and percentage. Only the test's own sections appear.
 */
export function resultTable(content: TestContent, rows: ResultRow[]): ResultTable {
  if (usesPoints(content)) {
    const sections = generalSections(content);
    const { max } = generalTotal(content, {});
    const columns: Column[] = [
      ...BASE,
      ...sections.map((s): Column => ({ header: `${(content.format === "education" && EDUCATION_LABEL[s.key]) || SECTION_LABEL[s.key]} (/${s.max})`, width: 14, kind: "number" })),
      { header: `Total (/${max})`, width: 12, kind: "number" },
      { header: "%", width: 8, kind: "percent" },
    ];
    return {
      columns,
      rows: rows.map((r) => {
        const points = r.attempt.feedback.points ?? {};
        const { total } = generalTotal(content, points);
        return [
          ...baseCells(r),
          ...sections.map((s) => points[s.key] ?? null),
          total,
          total != null && max > 0 ? Math.round((total / max) * 1000) / 10 : null,
        ];
      }),
    };
  }

  const s = includedSkills(content);
  const columns: Column[] = [...BASE];
  const pick: ((a: Attempt) => Cell)[] = [];
  if (s.listening) {
    columns.push({ header: "Listening correct", width: 11, kind: "number" }, { header: "Listening band", width: 11, kind: "band" });
    pick.push((a) => a.listeningRaw, (a) => a.listeningBand);
  }
  if (s.reading) {
    columns.push({ header: "Reading correct", width: 11, kind: "number" }, { header: "Reading band", width: 11, kind: "band" });
    pick.push((a) => a.readingRaw, (a) => a.readingBand);
  }
  if (s.writing) {
    columns.push({ header: "Writing band", width: 11, kind: "band" });
    pick.push((a) => a.writingBand);
  }
  if (s.speaking) {
    columns.push({ header: "Speaking band", width: 11, kind: "band" });
    pick.push((a) => a.speakingBand);
  }
  columns.push({ header: "Overall band", width: 11, kind: "band" });
  pick.push((a) => a.overallBand);

  return { columns, rows: rows.map((r) => [...baseCells(r), ...pick.map((f) => f(r.attempt))]) };
}

/** Excel sheet names: at most 31 characters, none of \ / ? * : [ ], unique in the workbook. */
export function sheetName(title: string, taken: Set<string>): string {
  const base = title.replace(/[\\/?*:[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Results";
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  taken.add(name.toLowerCase());
  return name;
}
