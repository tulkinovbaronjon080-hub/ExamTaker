/**
 * The platform's own time zone. "Which day" a student took a test, the times in Excel and the
 * dates on screen all follow it, whatever the server's zone is (Vercel runs in UTC, five hours
 * behind Tashkent). Pure functions, safe on the client and the server.
 */
export const TIME_ZONE = process.env.NEXT_PUBLIC_TIME_ZONE || "Asia/Tashkent";

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar fields of an instant as seen in a time zone. */
function fieldsIn(d: Date, tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, Number(x.value)]));
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute, second: p.second };
}

/** How far the zone's clock is ahead of UTC at that instant, in milliseconds (Tashkent: +5 h). */
export function zoneOffsetMs(d: Date, tz = TIME_ZONE): number {
  const f = fieldsIn(d, tz);
  const shown = Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute, f.second);
  return shown - (d.getTime() - d.getUTCMilliseconds());
}

/** 00:00 of a calendar day in the zone. Month is 1–12; an overflowing day rolls over (Dec 32 = Jan 1). */
export function startOfDay(year: number, month: number, day: number, tz = TIME_ZONE): Date {
  const midnightUtc = Date.UTC(year, month - 1, day);
  let t = midnightUtc - zoneOffsetMs(new Date(midnightUtc), tz);
  // Again with the offset at the result itself, in case the clocks change that night.
  t = midnightUtc - zoneOffsetMs(new Date(t), tz);
  return new Date(t);
}

/**
 * "2026-12-06T10:00" (a datetime-local field) read as clock time in the zone → the instant.
 * Null when empty or not a real date and time.
 */
export function parseDateTime(value: string, tz = TIME_ZONE): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(asUtc);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
  let t = asUtc - zoneOffsetMs(new Date(asUtc), tz);
  t = asUtc - zoneOffsetMs(new Date(t), tz);
  return new Date(t);
}

/** The instant as "2026-12-06T10:00" in the zone, for a datetime-local field ("" for null). */
export function dateTimeValue(d: Date | null | undefined, tz = TIME_ZONE): string {
  if (!d) return "";
  return wallClock(d, tz).toISOString().slice(0, 16);
}

/** "2026-12-05": the calendar day of an instant in the zone. */
export function dayIn(d: Date, tz = TIME_ZONE): string {
  const f = fieldsIn(d, tz);
  return `${f.year}-${String(f.month).padStart(2, "0")}-${String(f.day).padStart(2, "0")}`;
}

/**
 * The instant shifted so that its UTC fields read the zone's clock time. Excel stores a time
 * without a zone, and the Excel writer uses the UTC fields, so 09:00 in Tashkent shows as 09:00.
 */
export function wallClock(d: Date, tz = TIME_ZONE): Date {
  return new Date(d.getTime() + zoneOffsetMs(d, tz));
}
