"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";

type Props = {
  storageKey: string;
  audio: { url: string; part: number | null }[];
  volume: number;
  /** Called when a new recording starts, so the view can follow the audio part. */
  onPartChange: (part: number) => void;
  /** The student is leaving for another section: the recording ends here, so going away is never a pause. */
  stopped: boolean;
};

type Saved = { index: number; time: number; finished: boolean };

/** The recording has begun and is not over yet. */
export function recordingUnderWay(storageKey: string): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Saved | null;
    return saved != null && !saved.finished && (saved.index > 0 || saved.time > 0);
  } catch {
    return false;
  }
}

/**
 * Plays the recordings once, in order, with no pause or seek controls —
 * as in the real test. Position is kept in localStorage so a page reload
 * resumes where the candidate was instead of restarting.
 */
export function ListeningPlayer({ storageKey, audio, volume, onPartChange, stopped }: Props) {
  const ref = useRef<HTMLAudioElement>(null);
  const [state, setState] = useState<Saved>({ index: 0, time: 0, finished: audio.length === 0 });
  const [loaded, setLoaded] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [progress, setProgress] = useState(0);

  // Restore saved position once on mount.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Saved | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from localStorage
      if (saved) setState(saved);
    } catch {}
    setLoaded(true);
  }, [storageKey]);

  const current = audio[state.index];

  useEffect(() => {
    if (current?.part != null) onPartChange(current.part);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.index]);

  useEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [volume]);

  // Next.js may keep a left page mounted but hidden (React <Activity>); make sure the audio stops.
  useEffect(() => {
    const el = ref.current;
    return () => el?.pause();
  }, []);

  useEffect(() => {
    if (!stopped) return;
    ref.current?.pause();
    const over: Saved = { index: audio.length - 1, time: 0, finished: true };
    localStorage.setItem(storageKey, JSON.stringify(over));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the shell ended the recording
    setState(over);
  }, [stopped, audio.length, storageKey]);

  // Load the current recording, seek to the saved time and start playing.
  useEffect(() => {
    const el = ref.current;
    if (!loaded || !el || !current || state.finished) return;
    el.src = current.url;
    const startAt = state.time;
    const onMeta = () => {
      if (startAt > 0 && startAt < el.duration) el.currentTime = startAt;
      el.play().then(
        () => setBlocked(false),
        () => setBlocked(true),
      );
    };
    el.addEventListener("loadedmetadata", onMeta, { once: true });
    el.load();
    return () => el.removeEventListener("loadedmetadata", onMeta);
    // Only reload when the recording changes, not on every saved time tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, state.index, state.finished]);

  function persist(next: Saved) {
    localStorage.setItem(storageKey, JSON.stringify(next));
  }

  function handleTimeUpdate() {
    const el = ref.current!;
    if (stopped) return;
    if (el.duration) setProgress(el.currentTime / el.duration);
    persist({ index: state.index, time: el.currentTime, finished: false });
  }

  function handleEnded() {
    const nextIndex = state.index + 1;
    const next: Saved =
      nextIndex < audio.length ? { index: nextIndex, time: 0, finished: false } : { ...state, finished: true };
    persist(next);
    setState(next);
    setProgress(0);
  }

  const status = state.finished
    ? "Recording finished — check your answers"
    : blocked
      ? "Audio is waiting to start"
      : "Audio is playing";

  return (
    <div className="flex items-center gap-3 text-sm">
      {/* No controls: candidates cannot pause, rewind or replay. */}
      <audio ref={ref} preload="auto" onTimeUpdate={handleTimeUpdate} onEnded={handleEnded} />
      {blocked && !state.finished ? (
        <button
          type="button"
          onClick={() => ref.current?.play().then(() => setBlocked(false))}
          className="inline-flex min-h-10 animate-pulse-soft items-center gap-2 rounded-md bg-exam-accent px-3 py-1.5 font-semibold text-exam-accent-fg"
        >
          <Icon name="play" className="size-4" />
          Start audio
        </button>
      ) : (
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className={`inline-block size-2 rounded-full ${state.finished ? "bg-exam-subtle" : "animate-pulse-soft bg-exam-ok"}`}
          />
          <span>{status}</span>
        </span>
      )}
      {!state.finished && audio.length > 0 && (
        <span className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-exam-muted sm:block" aria-hidden>
          <span className="block h-full bg-exam-accent" style={{ width: `${progress * 100}%` }} />
        </span>
      )}
      {audio.length > 1 && !state.finished && (
        <span className="text-exam-subtle">
          Recording {state.index + 1} of {audio.length}
        </span>
      )}
    </div>
  );
}
