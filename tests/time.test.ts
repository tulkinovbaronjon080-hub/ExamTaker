import { describe, expect, it } from "vitest";
import { dateTimeValue, dayIn, parseDateTime, startOfDay, TIME_ZONE, wallClock, zoneOffsetMs } from "@/lib/time";

const HOUR = 3_600_000;

describe("platform time zone", () => {
  it("defaults to Tashkent", () => {
    expect(TIME_ZONE).toBe("Asia/Tashkent");
    expect(zoneOffsetMs(new Date("2026-12-05T12:00:00Z"))).toBe(5 * HOUR);
  });

  it("finds the start of a day in the zone", () => {
    expect(startOfDay(2026, 12, 5)).toEqual(new Date("2026-12-04T19:00:00Z"));
    // Day overflow rolls into the next month/year.
    expect(startOfDay(2026, 12, 32)).toEqual(new Date("2026-12-31T19:00:00Z"));
    // A zone with summer time: London is UTC+1 in July, UTC+0 in January.
    expect(startOfDay(2026, 7, 1, "Europe/London")).toEqual(new Date("2026-06-30T23:00:00Z"));
    expect(startOfDay(2026, 1, 1, "Europe/London")).toEqual(new Date("2026-01-01T00:00:00Z"));
  });

  it("tells which day an instant falls on in the zone", () => {
    // 20:30 UTC on the 4th is already 01:30 on the 5th in Tashkent.
    expect(dayIn(new Date("2026-12-04T20:30:00Z"))).toBe("2026-12-05");
    expect(dayIn(new Date("2026-12-04T18:59:59Z"))).toBe("2026-12-04");
  });

  it("reads and writes datetime-local fields in the zone", () => {
    // 10:00 in Tashkent = 05:00 UTC.
    expect(parseDateTime("2026-12-06T10:00")).toEqual(new Date("2026-12-06T05:00:00Z"));
    expect(dateTimeValue(new Date("2026-12-06T05:00:00Z"))).toBe("2026-12-06T10:00");
    expect(dateTimeValue(null)).toBe("");
    expect(parseDateTime("")).toBeNull();
    expect(parseDateTime("2026-02-30T10:00")).toBeNull();
    expect(parseDateTime("2026-12-06T24:00")).toBeNull();
  });

  it("shifts times so Excel shows the zone's clock", () => {
    // 04:00 UTC = 09:00 in Tashkent.
    expect(wallClock(new Date("2026-12-05T04:00:00Z")).toISOString()).toBe("2026-12-05T09:00:00.000Z");
  });
});
