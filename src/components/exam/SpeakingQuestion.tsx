"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { duringSystemPrompt } from "./focus-guard";

type Status = "idle" | "starting" | "preparing" | "recording" | "uploading";

type Props = {
  attemptId: number;
  n: number;
  prompt: string;
  /** Thinking time before the recording starts automatically. */
  prepSeconds: number;
  /** The recording stops automatically after this many seconds. */
  answerSeconds: number;
  /** File name of the saved recording, if the question has been answered. */
  recorded?: string;
  /** Another question is being recorded right now. */
  locked: boolean;
  onActiveChange: (n: number | null) => void;
  onRecorded: (n: number, file: string) => void;
  /** Lets the shell save an unfinished recording when the section ends (button or timer). */
  registerStop: (fn: (() => Promise<void>) | null) => void;
  onFocus: (n: number) => void;
};

/** Best format this browser can record: Chrome/Edge → webm, Firefox → ogg, Safari → mp4. */
function pickMimeType(): string | undefined {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
}

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * One speaking question: optional preparation countdown, then a microphone
 * recording that stops by itself at the time limit. The recording is uploaded
 * straight away; the candidate can listen back and record it again.
 */
export function SpeakingQuestion({
  attemptId,
  n,
  prompt,
  prepSeconds,
  answerSeconds,
  recorded,
  locked,
  onActiveChange,
  onRecorded,
  registerStop,
  onFocus,
}: Props) {
  const [status, setStatus] = useState<Status>("idle");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const endsAt = useRef(0);
  const saved = useRef<Promise<void> | null>(null);

  function releaseMic() {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }

  function done() {
    setStatus("idle");
    onActiveChange(null);
    registerStop(null);
  }

  async function upload(blob: Blob) {
    setStatus("uploading");
    try {
      const body = new FormData();
      body.append("attemptId", String(attemptId));
      body.append("n", String(n));
      body.append("file", blob, `answer-${n}`);
      const res = await fetch("/api/recordings", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { file?: string; error?: string };
      if (!res.ok || !data.file) throw new Error(data.error ?? "Upload failed");
      onRecorded(n, data.file);
    } catch (e) {
      setError(`Your answer was not saved (${(e as Error).message}). Please record it again.`);
    } finally {
      done();
    }
  }

  function startRecording() {
    const s = stream.current;
    if (!s) return;
    const mimeType = pickMimeType();
    // 64 kbps is plenty for speech and keeps a 5-minute answer near 2.4 MB (Vercel accepts 4.5 MB per upload).
    const rec = new MediaRecorder(s, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64_000 });
    chunks.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.current.push(e.data);
    };
    saved.current = new Promise<void>((resolve) => {
      rec.onstop = () => {
        releaseMic();
        const blob = new Blob(chunks.current, { type: rec.mimeType || mimeType || "audio/webm" });
        void upload(blob).finally(resolve);
      };
    });
    rec.start(1000);
    recorder.current = rec;
    endsAt.current = Date.now() + answerSeconds * 1000;
    setSecondsLeft(answerSeconds);
    setStatus("recording");
  }

  function stopRecording(): Promise<void> {
    const rec = recorder.current;
    recorder.current = null;
    if (rec && rec.state !== "inactive") rec.stop();
    return saved.current ?? Promise.resolve();
  }

  /** Used by the shell when the section ends: keep what was said (also while it uploads), drop an unfinished preparation. */
  function stopForFinish(): Promise<void> {
    if (saved.current) return stopRecording();
    releaseMic();
    done();
    return Promise.resolve();
  }

  async function begin() {
    setError(null);
    saved.current = null;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(
        "The microphone cannot be used on this page. Ask your teacher: the site must be opened over HTTPS (or on localhost).",
      );
      return;
    }
    onActiveChange(n);
    setStatus("starting");
    try {
      // The permission prompt takes focus from the page; that must not count as leaving the exam.
      stream.current = await duringSystemPrompt(() =>
        navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        }),
      );
    } catch {
      setError("Microphone access was blocked. Allow the microphone in the browser, then try again.");
      setStatus("idle");
      onActiveChange(null);
      return;
    }
    registerStop(stopForFinish);
    if (prepSeconds > 0) {
      endsAt.current = Date.now() + prepSeconds * 1000;
      setSecondsLeft(prepSeconds);
      setStatus("preparing");
    } else {
      startRecording();
    }
  }

  // Countdown for preparation and recording; moves on automatically at zero.
  const onTick = useEffectEvent(() => {
    const left = Math.max(0, Math.ceil((endsAt.current - Date.now()) / 1000));
    setSecondsLeft(left);
    if (left > 0) return;
    if (status === "preparing") startRecording();
    else if (status === "recording") void stopRecording();
  });

  useEffect(() => {
    if (status !== "preparing" && status !== "recording") return;
    const id = setInterval(onTick, 250);
    return () => clearInterval(id);
  }, [status]);

  // Leaving the page: never keep the microphone open.
  useEffect(
    () => () => {
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  const btn =
    "inline-flex min-h-11 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div
      id={`q-${n}`}
      onFocus={() => onFocus(n)}
      className="scroll-mt-24 rounded-xl border border-exam-border bg-exam-panel p-5"
    >
      <div className="flex gap-3">
        <span className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md border border-exam-border px-1.5 text-sm font-bold">
          {n}
        </span>
        <div className="min-w-0 flex-1">
          <p className="leading-relaxed whitespace-pre-line">{prompt}</p>
          <p className="mt-1 text-xs text-exam-subtle">
            {prepSeconds > 0 && `Preparation ${clock(prepSeconds)} · `}Speak for up to {clock(answerSeconds)}
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 pl-10" aria-live="polite">
        {status === "idle" && (
          <button
            type="button"
            data-q={n}
            disabled={locked}
            onClick={() => void begin()}
            className={`${btn} ${recorded ? "border border-exam-border hover:bg-exam-muted" : "bg-exam-accent text-exam-accent-fg hover:opacity-90"}`}
          >
            {!recorded && prepSeconds === 0 && <Icon name="mic" />}
            {recorded ? "Record again" : prepSeconds > 0 ? "Start preparation" : "Start recording"}
          </button>
        )}
        {status === "starting" && <span className="text-sm text-exam-subtle">Waiting for the microphone…</span>}
        {status === "preparing" && (
          <>
            <span className="rounded-full bg-exam-warn px-3 py-1 font-mono font-bold text-exam-panel tabular-nums">
              {clock(secondsLeft)}
            </span>
            <span className="text-sm">Prepare your answer. Recording starts automatically.</span>
            <button
              type="button"
              onClick={() => {
                endsAt.current = 0;
              }}
              className={`${btn} border border-exam-border hover:bg-exam-muted`}
            >
              Start speaking now
            </button>
          </>
        )}
        {status === "recording" && (
          <>
            <span className="flex items-center gap-2 font-semibold text-exam-danger">
              <span aria-hidden className="inline-block size-2.5 animate-pulse-soft rounded-full bg-exam-danger" />
              Recording · {clock(secondsLeft)} left
            </span>
            <button
              type="button"
              onClick={() => void stopRecording()}
              className={`${btn} border-2 border-exam-danger text-exam-danger hover:bg-exam-danger-bg`}
            >
              <Icon name="stop" className="size-4" />
              Stop
            </button>
          </>
        )}
        {status === "uploading" && <span className="text-sm text-exam-subtle">Saving your answer…</span>}
        {status === "idle" && recorded && (
          <>
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-exam-ok">
              <Icon name="check" className="size-4" />
              Answer saved
            </span>
            <audio controls preload="none" src={`/api/recordings/${recorded}`} className="h-9 max-w-full" />
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 pl-10 text-sm text-exam-danger">
          {error}
        </p>
      )}
    </div>
  );
}
