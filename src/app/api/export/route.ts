import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth";
import { type Cell, type Column, dayValue, parseResultFilters, resultTable, sheetName, singleDay } from "@/lib/result-table";
import { findResults } from "@/lib/results-query";
import { wallClock } from "@/lib/time";

const NUM_FMT: Partial<Record<Column["kind"], string>> = {
  date: "dd.mm.yyyy hh:mm",
  band: "0.0",
  number: "0.##",
  percent: '0.0"%"',
};

/**
 * Staff download submissions as an Excel workbook: GET /api/export?test=3&from=2026-12-01&to=2026-12-31&status=graded
 * (or ?day=2026-12-05 for everyone who took a test that day). One sheet per test, because IELTS
 * and General English tests have different columns; students in alphabetical order.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role === "student" || user.mustChangePassword) {
    return Response.json({ error: "Only staff can export results." }, { status: 403 });
  }

  const filters = parseResultFilters(Object.fromEntries(new URL(request.url).searchParams));
  const results = await findResults(filters, user);

  // Group by test; inside each sheet, students in alphabetical order (then earliest attempt first).
  results.sort(
    (a, b) =>
      a.studentName.localeCompare(b.studentName) || a.attempt.startedAt.getTime() - b.attempt.startedAt.getTime(),
  );
  const byTest = new Map<number, { title: string; content: (typeof results)[number]["content"]; rows: typeof results }>();
  for (const r of results) {
    const entry = byTest.get(r.testId) ?? { title: r.testTitle, content: r.content, rows: [] };
    entry.rows.push(r);
    byTest.set(r.testId, entry);
  }

  const book = new ExcelJS.Workbook();
  book.creator = "English Exam Platform";
  book.created = new Date();
  const taken = new Set<string>();

  for (const { title, content, rows } of byTest.values()) {
    const table = resultTable(content, rows);
    const sheet = book.addWorksheet(sheetName(title, taken), { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = table.columns.map((c) => ({ header: c.header, width: c.width, style: { numFmt: NUM_FMT[c.kind] } }));
    // Times as the platform's clock shows them (the server itself may run in UTC).
    sheet.addRows(table.rows.map((row) => row.map((v: Cell) => (v instanceof Date ? wallClock(v) : (v ?? "")))));
    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.alignment = { vertical: "middle", wrapText: true };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: table.columns.length } };
  }

  if (byTest.size === 0) {
    const sheet = book.addWorksheet("Results");
    sheet.addRow(["No submissions match these filters."]);
  }

  const buffer = await book.xlsx.writeBuffer();
  const only = filters.testId && byTest.size === 1 ? [...byTest.values()][0].title : "all-tests";
  const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
  // "results-assignment-1-group-101-2026-12-06.xlsx" when one group was chosen.
  const slug = [slugOf(only) || "results", filters.group && `group-${slugOf(filters.group) || "x"}`].filter(Boolean).join("-");
  // A one-day export is named after that day, anything else after today.
  const filename = `results-${slug}-${singleDay(filters) ?? dayValue(new Date())}.xlsx`;

  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
