import type { Role } from "@/db/schema";
import { EXAM_FORMATS, type ExamFormat } from "./test-schema";

/** A test's subject when the teacher has not typed one. */
const DEFAULT_SUBJECT: Record<ExamFormat, string> = { ielts: "IELTS", general: "General English", academic: "Academic English", education: "Education Society" };

export const DEFAULT_SUBJECTS = Object.values(DEFAULT_SUBJECT);

export const defaultSubject = (format: ExamFormat | undefined) => DEFAULT_SUBJECT[format ?? "ielts"];

/**
 * The exam types offered to someone limited to these subjects (null = not limited): the ones the subjects are named
 * after. A subject of another name ("History") may be tested with any type, so then all are offered.
 */
export function formatsFor(own: string[] | null): ExamFormat[] {
  const all = [...EXAM_FORMATS];
  if (!own?.length || own.some((s) => !DEFAULT_SUBJECTS.includes(s))) return all;
  return all.filter((f) => own.includes(DEFAULT_SUBJECT[f]));
}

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
