import { describe, expect, it } from "vitest";
import { normalizeLogin, parseStudentList, STUDENT_ID, studentEmail } from "@/lib/students";

describe("normalizeLogin", () => {
  it("lower-cases emails and upper-cases student IDs without spaces", () => {
    expect(normalizeLogin("  Ali@Uni.UZ ")).toBe("ali@uni.uz");
    expect(normalizeLogin(" u22 10345 ")).toBe("U2210345");
    expect(normalizeLogin("2210345")).toBe("2210345");
  });

  it("turns a student ID into the university email", () => {
    expect(studentEmail("260188", "npuu.uz")).toBe("260188@npuu.uz");
    expect(studentEmail("U2210345", "npuu.uz")).toBe("u2210345@npuu.uz");
    expect(studentEmail("ali@uni.uz", "npuu.uz")).toBe("ali@uni.uz");
  });

  it("accepts student IDs with at least one digit", () => {
    expect(STUDENT_ID.test("2210345")).toBe(true);
    expect(STUDENT_ID.test("U22-10345")).toBe(true);
    expect(STUDENT_ID.test("ALIYEV")).toBe(false);
    expect(STUDENT_ID.test("12")).toBe(false);
  });
});

describe("parseStudentList", () => {
  it("reads two columns copied from Excel, skipping a header and a row-number column", () => {
    const text = "№\tStudent ID\tFull name\n1\t2210345\tAliyev Vali\n2\t2210346\tKarimova Dilnoza\n";
    expect(parseStudentList(text)).toEqual({
      students: [
        { studentId: "2210345", name: "Aliyev Vali" },
        { studentId: "2210346", name: "Karimova Dilnoza" },
      ],
      errors: [],
      duplicates: [],
    });
  });

  it("joins surname and first name in separate columns, in any order", () => {
    const { students } = parseStudentList("Aliyev\tVali\tu2210345\nKarimova; Dilnoza; U2210346");
    expect(students).toEqual([
      { studentId: "U2210345", name: "Aliyev Vali" },
      { studentId: "U2210346", name: "Karimova Dilnoza" },
    ]);
  });

  it("accepts commas and plain spaces", () => {
    const { students } = parseStudentList("2210345, Aliyev Vali\n2210346 Karimova Dilnoza Olimovna");
    expect(students).toEqual([
      { studentId: "2210345", name: "Aliyev Vali" },
      { studentId: "2210346", name: "Karimova Dilnoza Olimovna" },
    ]);
  });

  it("reports lines without an ID or name, and IDs listed twice", () => {
    const result = parseStudentList("2210345 Aliyev Vali\nKarimova Dilnoza\n2210346\n\n2210345 Aliyev Vali");
    expect(result.students).toEqual([{ studentId: "2210345", name: "Aliyev Vali" }]);
    expect(result.errors).toEqual([
      { line: 2, text: "Karimova Dilnoza" },
      { line: 3, text: "2210346" },
    ]);
    expect(result.duplicates).toEqual(["2210345"]);
  });
});
