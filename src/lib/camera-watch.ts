/**
 * What the camera noticed during an exam, turned into warnings for the student. Pure logic: the frames are looked at
 * in public/vision/worker.js and never leave the student's browser.
 */

/** Warnings about what is in the picture. */
export const SEEN_KINDS = ["phone", "many", "away", "none"] as const;
export type SeenKind = (typeof SEEN_KINDS)[number];
/** Everything counted for the teacher. off: the camera was switched off; failed: this browser could not run the check. */
export const CAMERA_KINDS = [...SEEN_KINDS, "off", "failed"] as const;
export type CameraKind = (typeof CAMERA_KINDS)[number];
export type CameraWarnings = Partial<Record<CameraKind, number>>;

export const isCameraKind = (v: unknown): v is CameraKind => (CAMERA_KINDS as readonly unknown[]).includes(v);

/** Warnings the student got ("failed" is not one: nothing was being watched). */
export const warningCount = (w: CameraWarnings | null | undefined): number =>
  CAMERA_KINDS.reduce((n, k) => (k === "failed" ? n : n + (w?.[k] ?? 0)), 0);

export type Look = {
  /** size: width of the face as a share of the picture. turn: degrees to the side, 0 = straight at the camera. */
  faces: { size: number; turn: number }[];
  /** null = phones were not looked for this time. */
  phone: boolean | null;
};

/** How long something must go on before it is a warning: glances and one bad frame are not. */
const AFTER_MS: Record<SeenKind, number> = { phone: 1500, many: 3000, away: 4000, none: 6000 };
/** A warning stays up at least this long, so it can be read. */
const SHOW_MS = 5000;
/** The thing must be gone this long before the next time counts as a new warning. */
const CLEAR_MS = 2000;
/** Turned this far from the student's usual position is "looking away". */
const TURN = 25;
/** A webcam or screen may stand to one side: the usual position is learnt, up to this angle. */
const USUAL_MAX = 15;
/** People sitting further back in the room are smaller in the picture than the student. */
const NEAR = 0.6;

/** Feed it what each frame showed; it says which warning to show now, and which one has just begun. */
export function cameraWatcher() {
  let usual = 0;
  let lastTurn = 0;
  let phone = false;
  let shown: { kind: SeenKind; from: number; last: number } | null = null;
  let before = 0;
  let since: Partial<Record<SeenKind, number>> = {};

  return (look: Look, at: number): { show: SeenKind | null; began: SeenKind | null } => {
    const [me, ...others] = [...look.faces].sort((a, b) => b.size - a.size);
    // Nothing was looked at for a while (the page was hidden): start afresh.
    if (at - before > 15_000) since = {};
    before = at;
    if (look.phone != null) phone = look.phone;
    if (me) {
      lastTurn = me.turn - usual;
      if (Math.abs(lastTurn) < 12) usual = Math.max(-USUAL_MAX, Math.min(USUAL_MAX, usual + lastTurn * 0.05));
    }
    // A face turned right round is no longer found at all: that is still looking away.
    const turned = Math.abs(lastTurn) > (me ? TURN : TURN - 8);
    const now: Record<SeenKind, boolean> = {
      phone,
      many: others.some((f) => f.size > me.size * NEAR),
      away: turned,
      none: !me && !turned,
    };

    let due: SeenKind | null = null;
    for (const kind of SEEN_KINDS) {
      if (!now[kind]) delete since[kind];
      else if (at - (since[kind] ??= at) >= AFTER_MS[kind]) due ??= kind;
    }

    if (shown && now[shown.kind]) shown.last = at;
    if (shown && at - shown.last >= CLEAR_MS && at - shown.from >= SHOW_MS) shown = null;
    // A phone in the picture replaces a lesser warning; otherwise one at a time.
    if (due && due !== shown?.kind && (!shown || due === "phone")) {
      shown = { kind: due, from: at, last: at };
      return { show: due, began: due };
    }
    return { show: shown?.kind ?? null, began: null };
  };
}
