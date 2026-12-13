import { describe, expect, it } from "vitest";
import { cameraWatcher, isCameraKind, type Look, warningCount } from "@/lib/camera-watch";

const face = (turn = 0, size = 0.3) => ({ turn, size });
const look = (faces: Look["faces"], phone: boolean | null = false): Look => ({ faces, phone });

/** Shows the same thing every 700 ms for `ms`, and gives the warnings that began and the last one shown. */
function run(watch: ReturnType<typeof cameraWatcher>, from: number, ms: number, l: Look) {
  const began: string[] = [];
  let show: string | null = null;
  let at = from;
  for (; at < from + ms; at += 700) {
    const r = watch(l, at);
    if (r.began) began.push(r.began);
    show = r.show;
  }
  return { began, show, at };
}

describe("camera warnings", () => {
  it("says nothing while the student looks at the screen", () => {
    expect(run(cameraWatcher(), 0, 60_000, look([face(8)]))).toMatchObject({ began: [], show: null });
  });

  it("lets a glance pass, and warns once about a long look to either side", () => {
    for (const turn of [50, -50]) {
      const w = cameraWatcher();
      const a = run(w, 0, 3000, look([face(turn)]));
      const b = run(w, a.at, 5000, look([face(0)]));
      expect([a.began, b.began]).toEqual([[], []]);
      expect(run(w, b.at, 20_000, look([face(turn)]))).toMatchObject({ began: ["away"], show: "away" });
    }
  });

  it("takes the warning away when the student looks back, and counts the next time again", () => {
    const w = cameraWatcher();
    const a = run(w, 0, 6000, look([face(50)]));
    const b = run(w, a.at, 8000, look([face(0)]));
    expect(b.show).toBeNull();
    expect(run(w, b.at, 6000, look([face(50)])).began).toEqual(["away"]);
  });

  it("tells a face turned out of sight from a student who is not there", () => {
    const w = cameraWatcher();
    const a = run(w, 0, 1400, look([face(40)]));
    expect(run(w, a.at, 8000, look([])).began).toEqual(["away"]);
    const gone = cameraWatcher();
    const b = run(gone, 0, 1400, look([face(0)]));
    expect(run(gone, b.at, 9000, look([])).began).toEqual(["none"]);
  });

  it("learns that the camera stands a little to one side", () => {
    const w = cameraWatcher();
    const a = run(w, 0, 60_000, look([face(11)]));
    expect(run(w, a.at, 10_000, look([face(34)])).began).toEqual([]);
  });

  it("minds a person next to the student, not those sitting behind", () => {
    expect(run(cameraWatcher(), 0, 10_000, look([face(), face(0, 0.08)])).began).toEqual([]);
    expect(run(cameraWatcher(), 0, 10_000, look([face(), face(0, 0.28)])).began).toEqual(["many"]);
  });

  it("needs more than one frame with a phone, and shows it before other warnings", () => {
    const w = cameraWatcher();
    expect(w(look([face()], true), 0).began).toBeNull();
    expect(w(look([face()], false), 700).began).toBeNull();
    const a = run(w, 1400, 6000, look([face(50)]));
    expect(a.began).toEqual(["away"]);
    expect(run(w, a.at, 4000, look([face(50)], true))).toMatchObject({ began: ["phone"], show: "phone" });
  });

  it("does not count the time the page was hidden", () => {
    const w = cameraWatcher();
    w(look([]), 0);
    expect(w(look([]), 60_000).began).toBeNull();
  });

  it("counts warnings, but not a check that never ran", () => {
    expect(warningCount(null)).toBe(0);
    expect(warningCount({ away: 2, phone: 1, failed: 1 })).toBe(3);
    expect(isCameraKind("away")).toBe(true);
    expect(isCameraKind("x') --")).toBe(false);
  });
});
