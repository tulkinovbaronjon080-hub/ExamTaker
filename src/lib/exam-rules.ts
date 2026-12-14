/**
 * Who may start a test, and when. Pure functions, safe on the client and the server.
 *
 * A test can be limited to some student groups, opened only between two times, protected by a
 * code the teacher gives out in the room, and taken a set number of times. Staff are never limited.
 */

/** "  ат 21 " → "ат 21": groups are compared without case and extra spaces. */
export function normalizeGroup(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

const groupKey = (g: string) => normalizeGroup(g).toLowerCase();

/** "101, 102; AT-21" → ["101", "102", "AT-21"] (duplicates and empty entries dropped). */
export function parseGroups(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[,;\n]/)) {
    const g = normalizeGroup(part);
    if (g && !seen.has(groupKey(g))) {
      seen.add(groupKey(g));
      out.push(g.slice(0, 40));
    }
  }
  return out;
}

/** Whether a student of this group sees a test meant for these groups (none listed = everyone). */
export function inGroups(groups: string[] | null | undefined, studentGroup: string | null | undefined): boolean {
  if (!groups || groups.length === 0) return true;
  if (!studentGroup) return false;
  const key = groupKey(studentGroup);
  return groups.some((g) => groupKey(g) === key);
}

export type TestRules = {
  maxAttempts: number | null;
  opensAt: Date | null;
  closesAt: Date | null;
  accessCode: string | null;
  groups: string[] | null;
};

export type Availability =
  /** Not for this student's group: not shown at all. */
  | { state: "hidden" }
  | { state: "upcoming"; opensAt: Date }
  | { state: "closed" }
  /** Every allowed attempt has been used. */
  | { state: "used_up"; used: number; max: number }
  | { state: "open"; needsCode: boolean; used: number; max: number | null };

/**
 * What a student can do with a published test right now.
 * `used` counts their finished attempts that still count (a teacher can allow a retake).
 * An attempt already in progress can always be continued, so callers check that first.
 */
export function availability(rules: TestRules, studentGroup: string | null, used: number, now = new Date()): Availability {
  if (!inGroups(rules.groups, studentGroup)) return { state: "hidden" };
  if (rules.opensAt && now < rules.opensAt) return { state: "upcoming", opensAt: rules.opensAt };
  if (rules.closesAt && now > rules.closesAt) return { state: "closed" };
  if (rules.maxAttempts != null && used >= rules.maxAttempts) {
    return { state: "used_up", used, max: rules.maxAttempts };
  }
  return { state: "open", needsCode: Boolean(rules.accessCode), used, max: rules.maxAttempts };
}

/** On an instructions screen for longer than this: the student has stopped, not paused between two sections. */
export const STALLED_MS = 30 * 60_000;

/** No section's clock is running and nothing has been heard from the student for a while. */
export function hasStalled(a: { startedAt: Date; sectionStartedAt: Date | null; lastSeenAt: Date | null }, now = Date.now()): boolean {
  return a.sectionStartedAt == null && now - Math.max(a.startedAt.getTime(), a.lastSeenAt?.getTime() ?? 0) > STALLED_MS;
}

/** Time allowed for the instructions screens between sections once a test has closed. */
export const BREAKS_MS = 30 * 60_000;

/**
 * A student who began before the closing time may finish, but not stop between two sections (no clock runs there)
 * and go on at home the next day: after closing, or once the test is hidden, they have the length of the whole test
 * since they began, plus some time for the instructions.
 */
export function tooLateToContinue(
  test: { published: boolean; closesAt: Date | null },
  startedAt: Date,
  totalMs: number,
  now = new Date(),
): boolean {
  const closed = !test.published || (test.closesAt != null && now > test.closesAt);
  return closed && now.getTime() > startedAt.getTime() + totalMs + BREAKS_MS;
}

/** The code a student typed matches the test's code (case and spaces don't matter). */
export function codeMatches(expected: string | null, given: string): boolean {
  if (!expected) return true;
  const clean = (s: string) => s.replace(/\s+/g, "").toUpperCase();
  return clean(expected) === clean(given) && clean(given) !== "";
}

/* ------------------------------------------------------------------ */
/* The photo taken before the exam                                      */
/* ------------------------------------------------------------------ */

const PHOTO_PREFIX = "data:image/jpeg;base64,";
const MAX_PHOTO_CHARS = 600_000; // about 450 KB; the page sends 50–100 KB

/** The base64 part of a photo sent by the exam page, or null when it is not a JPEG of a sensible size. */
export function photoFromDataUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith(PHOTO_PREFIX) || value.length > MAX_PHOTO_CHARS) return null;
  const base64 = value.slice(PHOTO_PREFIX.length);
  // Every JPEG starts with the bytes FF D8 FF, which is "/9j/" in base64.
  return /^\/9j\/[A-Za-z0-9+/]{1000,}={0,2}$/.test(base64) ? base64 : null;
}

/* ------------------------------------------------------------------ */
/* Shuffled multiple-choice options                                     */
/* ------------------------------------------------------------------ */

/** A small seeded random generator (mulberry32): the same seed always gives the same order. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The order to show `count` options in, as original indexes ([2, 0, 1] = show C, A, B).
 * Fixed per attempt and question, so reloading the page keeps the same order.
 */
export function optionOrder(attemptId: number, questionKey: string, count: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  const next = random(hash(`${attemptId}:${questionKey}`));
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
