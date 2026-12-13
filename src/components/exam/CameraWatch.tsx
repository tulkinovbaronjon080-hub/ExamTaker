"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { reportCamera } from "@/app/exam/actions";
import { Icon } from "@/components/icons";
import { cx } from "@/components/ui";
import type { Messages } from "@/i18n";
import { type CameraKind, cameraWatcher, type Look, type SeenKind } from "@/lib/camera-watch";
import { duringSystemPrompt } from "./focus-guard";

/** Shortest pause between two looks. A slow computer gets longer ones, so writing stays smooth. */
const PAUSE_MS = 700;
/** Not ready this long after a section started: the teacher is told that nothing was being watched. */
const LATE_MS = 90_000;

type FromWorker = { type: "ready" } | { type: "failed"; reason: string } | ({ type: "seen" } & Look);

/**
 * Keeps the camera on during the exam and warns the student when they look away, hold a phone, leave the picture or
 * someone joins them. Frames are looked at in this browser only (public/vision/worker.js): no photo or video is kept
 * or sent, just the number of warnings. It never stops the exam. Stays mounted between sections, so the camera and
 * the models are opened once, while the student reads the first instructions.
 */
export function CameraWatch({ attemptId, running, t }: { attemptId: number; running: boolean; t: Messages["cameraWatch"] }) {
  const [camera, setCamera] = useState<"opening" | "on" | "off">("opening");
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [seen, setSeen] = useState<SeenKind | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const worker = useRef<Worker | null>(null);
  const toldFailed = useRef(false);

  const report = useCallback(
    (kind: CameraKind) => {
      if (kind === "failed") {
        if (toldFailed.current) return;
        toldFailed.current = true;
      }
      reportCamera(attemptId, kind).catch(() => {});
    },
    [attemptId],
  );

  /* ---------- the camera ---------- */
  const closeCamera = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);
  const openCamera = useCallback(async () => {
    closeCamera();
    try {
      const s = await duringSystemPrompt(() =>
        navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } }),
      );
      // The student moved on while the browser was asking.
      if (!video.current) return s.getTracks().forEach((track) => track.stop());
      stream.current = s;
      // Unplugged, or permission taken back.
      s.getVideoTracks()[0]?.addEventListener("ended", () => setCamera("off"));
      video.current.srcObject = s;
      await video.current.play().catch(() => {});
      setCamera("on");
    } catch {
      setCamera("off");
    }
  }, [closeCamera]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens a device; state follows when it answers
    void openCamera();
    return closeCamera;
  }, [openCamera, closeCamera]);

  /* ---------- the worker ---------- */
  useEffect(() => {
    const fail = () => {
      setBroken(true);
      closeCamera();
    };
    let w: Worker;
    try {
      w = new Worker("/vision/worker.js");
    } catch {
      fail();
      return;
    }
    worker.current = w;
    w.addEventListener("error", fail);
    w.addEventListener("message", ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === "ready") setReady(true);
      if (data.type === "failed") {
        console.warn("Camera check stopped:", data.reason);
        fail();
      }
    });
    return () => {
      worker.current = null;
      w.terminate();
    };
  }, [closeCamera]);

  /* ---------- looking ---------- */
  const watching = running && ready && camera === "on" && !broken;
  useEffect(() => {
    const w = worker.current;
    if (!watching || !w) return;
    const watch = cameraWatcher();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let turn = 0;
    let phone = false;
    let sentAt = 0;
    const look = async () => {
      const v = video.current;
      // A hidden page gets no new frames; leaving it is counted elsewhere (see ExamShell).
      if (!v?.videoWidth || document.visibilityState === "hidden") {
        timer = setTimeout(look, PAUSE_MS);
        return;
      }
      try {
        const frame = await createImageBitmap(v);
        if (stopped) return frame.close();
        sentAt = performance.now();
        // Looking for a phone takes longest: every second time, and at once again to be sure of one.
        w.postMessage({ frame, phones: phone || turn++ % 2 === 0 }, [frame]);
      } catch {
        timer = setTimeout(look, PAUSE_MS);
      }
    };
    const onMessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type !== "seen" || stopped) return;
      const now = performance.now();
      if (data.phone != null) phone = data.phone;
      const { show, began } = watch(data, now);
      setSeen(show);
      if (began) report(began);
      timer = setTimeout(look, Math.max(PAUSE_MS, 2 * (now - sentAt)));
    };
    w.addEventListener("message", onMessage);
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
      w.removeEventListener("message", onMessage);
      setSeen(null);
    };
  }, [watching, report]);

  /* ---------- what the teacher should know ---------- */
  useEffect(() => {
    if (!running || camera !== "off" || broken) return;
    const id = setTimeout(() => report("off"), 3000);
    return () => clearTimeout(id);
  }, [running, camera, broken, report]);
  useEffect(() => {
    if (!running || (ready && !broken)) return;
    const id = setTimeout(() => report("failed"), broken ? 0 : LATE_MS);
    return () => clearTimeout(id);
  }, [running, ready, broken, report]);

  const warning = broken ? null : camera === "off" ? "off" : seen;
  return (
    // Never in the way of the mouse: the student can go on working under it.
    <div className="pointer-events-none fixed inset-x-0 top-20 z-30 flex justify-center px-3">
      <div
        className={cx(
          "flex max-w-xl items-center gap-4 rounded-xl bg-red-700 text-white shadow-2xl ring-1 ring-white/30",
          warning ? "animate-pop-in p-3 pr-5" : "size-px overflow-hidden opacity-0",
          warning === "off" && "flex-col sm:flex-row",
        )}
      >
        {/* The student sees what the camera sees, so they know what to change. Always playing: the check reads from it. */}
        <video
          ref={video}
          muted
          playsInline
          aria-hidden
          className={cx("aspect-[4/3] w-24 shrink-0 -scale-x-100 rounded-lg bg-slate-900 object-cover", warning === "off" && "hidden")}
        />
        <div role="alert" className="min-w-0">
          {warning && (
            <>
              <p className="flex items-start gap-2 font-semibold">
                <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
                {t[warning]}
              </p>
              {running && <p className="mt-1 text-sm text-red-50">{t.counted}</p>}
            </>
          )}
        </div>
        {warning === "off" && (
          <button
            type="button"
            onClick={openCamera}
            className="pointer-events-auto min-h-11 w-full shrink-0 rounded-lg bg-white px-4 font-semibold text-red-800 hover:bg-red-50 sm:w-auto"
          >
            {t.turnOn}
          </button>
        )}
      </div>
    </div>
  );
}
