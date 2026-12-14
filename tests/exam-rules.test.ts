import { describe, expect, it } from "vitest";
import { availability, codeMatches, hasStalled, inGroups, optionOrder, parseGroups, type TestRules, tooLateToContinue } from "@/lib/exam-rules";

const rules = (over: Partial<TestRules> = {}): TestRules => ({
  maxAttempts: null,
  opensAt: null,
  closesAt: null,
  accessCode: null,
  groups: null,
  ...over,
});
const now = new Date("2026-12-06T05:00:00Z"); // 10:00 in Tashkent

describe("groups", () => {
  it("reads a list typed by a teacher", () => {
    expect(parseGroups(" 101, 102;AT-21\n101 ,, ")).toEqual(["101", "102", "AT-21"]);
    expect(parseGroups("")).toEqual([]);
  });

  it("matches without case or extra spaces; no groups = everyone", () => {
    expect(inGroups(null, null)).toBe(true);
    expect(inGroups([], "101")).toBe(true);
    expect(inGroups(["AT-21"], " at-21 ")).toBe(true);
    expect(inGroups(["101"], "102")).toBe(false);
    expect(inGroups(["101"], null)).toBe(false);
  });
});

describe("availability", () => {
  it("is open with no rules", () => {
    expect(availability(rules(), null, 5, now)).toEqual({ state: "open", needsCode: false, used: 5, max: null });
  });

  it("hides tests meant for other groups", () => {
    expect(availability(rules({ groups: ["101"] }), "102", 0, now).state).toBe("hidden");
  });

  it("follows the opening times", () => {
    const window = { opensAt: new Date("2026-12-06T05:30:00Z"), closesAt: new Date("2026-12-06T07:00:00Z") };
    expect(availability(rules(window), null, 0, now)).toEqual({ state: "upcoming", opensAt: window.opensAt });
    expect(availability(rules(window), null, 0, new Date("2026-12-06T06:00:00Z")).state).toBe("open");
    expect(availability(rules(window), null, 0, new Date("2026-12-06T07:00:01Z")).state).toBe("closed");
  });

  it("stops at the attempt limit and asks for the code", () => {
    expect(availability(rules({ maxAttempts: 1 }), null, 1, now)).toEqual({ state: "used_up", used: 1, max: 1 });
    expect(availability(rules({ maxAttempts: 2, accessCode: "K7P2QX" }), null, 1, now)).toEqual({
      state: "open",
      needsCode: true,
      used: 1,
      max: 2,
    });
  });
});

describe("access code", () => {
  it("ignores case and spaces but must match", () => {
    expect(codeMatches(null, "")).toBe(true);
    expect(codeMatches("K7P2QX", " k7p 2qx ")).toBe(true);
    expect(codeMatches("K7P2QX", "K7P2QY")).toBe(false);
    expect(codeMatches("K7P2QX", "")).toBe(false);
  });
});

describe("shuffled options", () => {
  it("is a fixed order of every option for each attempt and question", () => {
    const order = optionOrder(42, "L3", 4);
    expect([...order].sort()).toEqual([0, 1, 2, 3]);
    expect(optionOrder(42, "L3", 4)).toEqual(order);
  });

  it("differs between students", () => {
    const orders = new Set(Array.from({ length: 20 }, (_, i) => optionOrder(i, "R14", 4).join("")));
    expect(orders.size).toBeGreaterThan(5);
  });
});

describe("a student who stopped", () => {
  const now = Date.parse("2026-12-14T06:00:00Z");
  const ago = (min: number) => new Date(now - min * 60_000);

  it("counts from the last contact, or from the start when there was none", () => {
    expect(hasStalled({ startedAt: ago(300), sectionStartedAt: null, lastSeenAt: ago(31) }, now)).toBe(true);
    expect(hasStalled({ startedAt: ago(300), sectionStartedAt: null, lastSeenAt: ago(5) }, now)).toBe(false);
    expect(hasStalled({ startedAt: ago(31), sectionStartedAt: null, lastSeenAt: null }, now)).toBe(true);
    expect(hasStalled({ startedAt: ago(5), sectionStartedAt: null, lastSeenAt: null }, now)).toBe(false);
  });

  it("never means a student whose section clock is running", () => {
    expect(hasStalled({ startedAt: ago(300), sectionStartedAt: ago(40), lastSeenAt: ago(39) }, now)).toBe(false);
  });
});

describe("going on after the test has closed", () => {
  const start = new Date("2026-12-13T05:00:00Z");
  const hour = 3_600_000;
  const at = (h: number) => new Date(start.getTime() + h * hour);
  const closing = { published: true, closesAt: at(1) };

  it("lets a student who began in time finish the whole test", () => {
    expect(tooLateToContinue(closing, start, 2 * hour, at(2.4))).toBe(false);
    expect(tooLateToContinue(closing, start, 2 * hour, at(2.6))).toBe(true);
  });
  it("does the same when the test was hidden instead, and never hurries anyone while it is open", () => {
    expect(tooLateToContinue({ published: false, closesAt: null }, start, hour, at(20))).toBe(true);
    expect(tooLateToContinue({ published: true, closesAt: null }, start, hour, at(200))).toBe(false);
    expect(tooLateToContinue({ published: true, closesAt: at(300) }, start, hour, at(200))).toBe(false);
  });
});
