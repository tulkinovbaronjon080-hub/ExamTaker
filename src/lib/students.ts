/**
 * Logins and student lists. Pure functions, safe on the client and the server.
 *
 * Everyone signs in with one "login": staff with their email, students with their student ID.
 * (Both are kept in the same unique column, users.email in the database.)
 */

export const isEmailLogin = (login: string) => login.includes("@");

/** "  ali@Uni.UZ " → "ali@uni.uz"; " u22 10345 " → "U2210345". */
export function normalizeLogin(raw: string): string {
  const s = raw.trim();
  return isEmailLogin(s) ? s.toLowerCase() : s.replace(/\s+/g, "").toUpperCase();
}

/** A student ID after normalizeLogin: letters, digits and dashes, 3–30 characters, at least one digit. */
export const STUDENT_ID = /^(?=.*\d)[A-Z0-9][A-Z0-9-]{2,29}$/;

/** Where a student's results are sent: their ID at the university's domain ("260188" → 260188@npuu.uz). */
export function studentEmail(login: string, domain: string): string {
  return isEmailLogin(login) ? login : `${login.toLowerCase()}@${domain}`;
}

export type StudentLine = { studentId: string; name: string };
export type StudentListError = { line: number; text: string };

/**
 * Reads a pasted list of students: one per line, "ID  Full name" in any order, separated by
 * tabs (copied from Excel), semicolons, commas or spaces. A row-number column ("1", "2", …),
 * a header row and empty lines are ignored; surname and first name in separate columns are joined.
 */
export function parseStudentList(text: string): {
  students: StudentLine[];
  errors: StudentListError[];
  duplicates: string[];
} {
  const students: StudentLine[] = [];
  const errors: StudentListError[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : line.includes(",") ? "," : null;
    const cells = (sep ? line.split(sep) : line.split(/\s+/)).map((c) => c.trim()).filter(Boolean);

    // The ID is the first cell that looks like one; short numbers are a row-number column.
    const isRowNumber = (c: string) => /^\d{1,3}\.?$/.test(c);
    const idIndex = cells.findIndex((c) => !isRowNumber(c) && STUDENT_ID.test(normalizeLogin(c)));
    const name = cells
      .filter((c, j) => j !== idIndex && !isRowNumber(c))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    if (idIndex === -1 || name.length < 2) {
      // A header such as "Student ID | Full name" has no ID in it: skip it quietly.
      if (students.length === 0 && errors.length === 0 && idIndex === -1) return;
      errors.push({ line: i + 1, text: line });
      return;
    }
    const studentId = normalizeLogin(cells[idIndex]);
    if (seen.has(studentId)) {
      duplicates.push(studentId);
      return;
    }
    seen.add(studentId);
    students.push({ studentId, name });
  });

  return { students, errors, duplicates };
}
