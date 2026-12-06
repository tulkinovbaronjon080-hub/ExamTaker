import { ATTEMPT_STATUSES, type Attempt, type AttemptStatus } from "@/db/schema";
import { generalSections, generalTotal, includedSkills, isGeneral } from "./scoring";
import type { TestContent } from "./test-schema";

/* ------------------------------------------------------------------ */
/* Filters shared by the Submissions page and the Excel export.         */
/* ------------------------------------------------------------------ */

export type ResultFilters = {
  status: AttemptStatus | null;
  testId: number | null;
  /** Inclusive, local time: start of the "from" day … end of the "to" day. */
  from: Date | null;
  to: Date | null;
};

type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** "2026-12-05" → that day at 00:00 local time (null when not a real date). */
export function parseDay(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

export function parseResultFilters(params: Params): ResultFilters {
  const status = one(params.status);
  const testId = Number(one(params.test));
  const from = parseDay(one(params.from));
  const toDay = parseDay(one(params.to));
  const to = toDay ? new Date(toDay.getFullYear(), toDay.getMonth(), toDay.getDate() + 1, 0, 0, 0, -1) : null;
  return {
    status: (ATTEMPT_STATUSES as readonly string[]).includes(status) ? (status as AttemptStatus) : null,
    testId: Number.isInteger(testId) && testId > 0 ? testId : null,
    from,
    to,
  };
}

/** "2026-12-05" for a date input. */
export function dayValue(d: Date | null): string {
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The same filters as a query string (for links and the export URL). */
export function filtersToQuery(f: ResultFilters, overrides: Partial<ResultFilters> = {}): string {
  const v = { ...f, ...overrides };
  const q = new URLSearchParams();
  if (v.status) q.set("status", v.status);
  if (v.testId) q.set("test", String(v.testId));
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

const SECTION_LABEL: Record<string, string> = {
  listening: "Listening",
  reading: "Reading",
  grammar: "Grammar",
  vocabulary: "Vocabulary",
  writing: "Writing",
  speaking: "Speaking",
};

export type ResultRow = { attempt: Attempt; studentName: string; studentLogin: string };
export type Cell = string | number | Date | null;
export type Column = { header: string; width: number; kind: "text" | "date" | "number" | "band" | "percent" };
export type ResultTable = { columns: Column[]; rows: Cell[][] };

const BASE: Column[] = [
  { header: "Student", width: 26, kind: "text" },
  { header: "Student ID / email", width: 28, kind: "text" },
  { header: "Started", width: 17, kind: "date" },
  { header: "Submitted", width: 17, kind: "date" },
  { header: "Status", width: 17, kind: "text" },
];

const baseCells = (r: ResultRow): Cell[] => [
  r.studentName,
  r.studentLogin,
  r.attempt.startedAt,
  r.attempt.submittedAt,
  STATUS_LABEL[r.attempt.status],
];

/**
 * Columns and rows for one test. IELTS: correct answers and bands per skill + overall.
 * General English: points per section, total and percentage. Only the test's own sections appear.
 */
export function resultTable(content: TestContent, rows: ResultRow[]): ResultTable {
  if (isGeneral(content)) {
    const sections = generalSections(content);
    const { max } = generalTotal(content, {});
    const columns: Column[] = [
      ...BASE,
      ...sections.map((s): Column => ({ header: `${SECTION_LABEL[s.key]} (/${s.max})`, width: 14, kind: "number" })),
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
