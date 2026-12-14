import type { Role } from "@/db/schema";
import type { ExamFormat } from "./test-schema";

/** A test's subject when the teacher has not typed one. */
const DEFAULT_SUBJECT: Record<ExamFormat, string> = { ielts: "IELTS", general: "General English", academic: "Academic English", education: "Education Society" };

export const DEFAULT_SUBJECTS = Object.values(DEFAULT_SUBJECT);

export const defaultSubject = (format: ExamFormat | undefined) => DEFAULT_SUBJECT[format ?? "ielts"];

/** Typed text as a subject: spaces tidied, and the spelling already in use when only the capitals differ. */
export function normalizeSubject(text: string, known: string[]): string {
  const clean = text.trim().replace(/\s+/g, " ").slice(0, 60);
  return known.find((s) => s.toLowerCase() === clean.toLowerCase()) ?? clean;
}

type Staff = { role: Role; subjects: string[] | null };

/** The only subjects this person works with, or null for all of them: admins, and teachers who have none set. */
export function ownSubjects(user: Staff): string[] | null {
  return user.role === "teacher" && user.subjects?.length ? user.subjects : null;
}

/** May this member of staff see and change tests of the subject, and their submissions? */
export function mayUseSubject(user: Staff, subject: string | null): boolean {
  const own = ownSubjects(user);
  return user.role !== "student" && (own == null || (subject != null && own.includes(subject)));
}
