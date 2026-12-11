"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/icons";

type Support = "unknown" | "ok" | "insecure" | "unsupported";
type Check = "idle" | "asking" | "listening" | "ok" | "silent" | "blocked";

const noSubscribe = () => () => {};

/** Can this page use the microphone at all? Browsers allow it only on https:// or localhost. */
function detectSupport(): Support {
  if (!window.isSecureContext) return "insecure";
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return "unsupported";
  return "ok";
}

const LISTEN_MS = 4000;
/** RMS level (0–1) that counts as "we heard you". Quiet rooms sit around 0.005. */
const HEARD = 0.03;

/**
 * Shown on the Speaking instructions screen, before the timer starts:
 * warns when the microphone cannot work on this page, and lets the student
 * try the microphone (permission + a live level meter) without losing time.
 */
export function MicCheck() {
  const support = useSyncExternalStore(noSubscribe, detectSupport, (): Support => "unknown");
  const [check, setCheck] = useState<Check>("idle");
  const [level, setLevel] = useState(0);
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  async function testMic() {
    cleanup.current?.();
    setCheck("asking");
    setLevel(0);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setCheck("blocked");
      return;
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let loudest = 0;
    let frame = 0;
    const started = performance.now();

    const stop = () => {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      cleanup.current = null;
    };
    cleanup.current = stop;
    setCheck("listening");

    const tick = () => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      loudest = Math.max(loudest, rms);
      setLevel(Math.min(1, rms * 8));
      if (performance.now() - started < LISTEN_MS) {
        frame = requestAnimationFrame(tick);
      } else {
        stop();
        setLevel(0);
        setCheck(loudest >= HEARD ? "ok" : "silent");
      }
    };
    frame = requestAnimationFrame(tick);
  }

  if (support === "unknown") return null;

  if (support !== "ok") {
    return (
      <div role="alert" className="mt-6 rounded-lg border-2 border-exam-fg px-4 py-3">
        <p className="flex items-center gap-2 font-bold">
          <Icon name="alert" />
          The microphone cannot be used on this page.
        </p>
        <p className="mt-1 text-sm">
          {support === "insecure"
            ? "Tell your teacher before you press Start: your answers cannot be recorded."
            : "This browser cannot record audio. Tell your teacher before you press Start, or use Google Chrome."}
        </p>
        {support === "insecure" && (
          <p className="mt-2 text-xs text-exam-subtle">
            For the teacher: browsers allow the microphone only on <strong>https://</strong> or{" "}
            <strong>http://localhost</strong>. This page is <span className="font-mono">{location.origin}</span>. See
            “Microphones need a secure page” in the README.
          </p>
        )}
      </div>
    );
  }

  const message: Record<Check, string> = {
    idle: "Check your microphone before you start. It takes 4 seconds and does not use your exam time.",
    asking: "Allow the microphone when the browser asks…",
    listening: "Say a few words now: “My name is … and I am ready.”",
    ok: "Your microphone works.",
    silent: "We could not hear you. Move the microphone closer, check that it is not muted, and try again.",
    blocked: "Microphone access was blocked. Click the icon in the address bar, allow the microphone, and try again.",
  };

  return (
    <div className="mt-6 rounded-lg border border-exam-border px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={testMic}
          disabled={check === "asking" || check === "listening"}
          className="rounded-lg border border-exam-border px-3 py-1.5 text-sm font-semibold hover:bg-exam-muted disabled:opacity-60"
        >
          {check === "idle" ? "Test microphone" : check === "asking" || check === "listening" ? "Listening…" : "Test again"}
        </button>
        <p
          aria-live="polite"
          className={`min-w-0 flex-1 text-sm ${check === "silent" || check === "blocked" || check === "ok" ? "font-semibold" : ""}`}
        >
          {message[check]}
        </p>
      </div>
      {check === "listening" && (
        <div
          role="meter"
          aria-label="Microphone level"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level * 100)}
          className="mt-3 h-2 overflow-hidden rounded-full bg-exam-muted"
        >
          <div className="h-full rounded-full bg-exam-accent transition-[width] duration-75" style={{ width: `${level * 100}%` }} />
        </div>
      )}
    </div>
  );
}
