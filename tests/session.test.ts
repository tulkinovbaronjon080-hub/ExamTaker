import { afterEach, describe, expect, it, vi } from "vitest";
import { signSession, verifySession } from "@/lib/session-token";

describe("how long a sign-in lasts", () => {
  afterEach(() => vi.useRealTimers());
  const HOUR = 3_600_000;

  it("ends the same day for students, after a week for staff", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-13T04:00:00Z") });
    const student = await signSession({ uid: 1, role: "student", sid: "a" });
    const teacher = await signSession({ uid: 2, role: "teacher" });
    vi.advanceTimersByTime(11 * HOUR);
    expect(await verifySession(student)).toEqual({ uid: 1, role: "student", sid: "a" });
    vi.advanceTimersByTime(2 * HOUR);
    expect(await verifySession(student)).toBeNull();
    expect(await verifySession(teacher)).toMatchObject({ uid: 2, role: "teacher" });
    vi.advanceTimersByTime(7 * 24 * HOUR);
    expect(await verifySession(teacher)).toBeNull();
  });
});
