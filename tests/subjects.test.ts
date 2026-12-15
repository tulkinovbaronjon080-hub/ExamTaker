import { describe, expect, it } from "vitest";
import { defaultSubject, formatsFor, mayUseSubject, normalizeSubject, ownSubjects } from "@/lib/subject-rules";

const teacher = (subjects: string[] | null) => ({ role: "teacher" as const, subjects });

describe("subjects", () => {
  it("limits a teacher to the subjects an admin chose", () => {
    expect(mayUseSubject(teacher(["Academic English"]), "Academic English")).toBe(true);
    expect(mayUseSubject(teacher(["Academic English"]), "General English")).toBe(false);
    expect(mayUseSubject(teacher(["Academic English"]), null)).toBe(false);
  });

  it("does not limit admins, or teachers with no subjects set", () => {
    expect(mayUseSubject({ role: "admin", subjects: ["Academic English"] }, "General English")).toBe(true);
    expect(mayUseSubject(teacher(null), "General English")).toBe(true);
    expect(mayUseSubject(teacher([]), null)).toBe(true);
    expect(ownSubjects(teacher([]))).toBeNull();
  });

  it("never counts a student as staff", () => {
    expect(mayUseSubject({ role: "student", subjects: null }, "General English")).toBe(false);
  });

  it("keeps one spelling of a subject", () => {
    expect(normalizeSubject("  academic   english ", ["Academic English"])).toBe("Academic English");
    expect(normalizeSubject("Physics", ["Academic English"])).toBe("Physics");
    expect(normalizeSubject("   ", ["Academic English"])).toBe("");
  });

  it("offers a limited teacher only the exam types of their subjects", () => {
    expect(formatsFor(["Education Society"])).toEqual(["education"]);
    expect(formatsFor(["Academic English", "General English"])).toEqual(["general", "academic"]);
    expect(formatsFor(["History"])).toHaveLength(4);
    expect(formatsFor(null)).toHaveLength(4);
  });

  it("names a subject by the exam type when none is typed", () => {
    expect(defaultSubject("academic")).toBe("Academic English");
    expect(defaultSubject(undefined)).toBe("IELTS");
  });
});
