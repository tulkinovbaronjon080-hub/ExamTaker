"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { beginSection, finishSection, goToSection, heartbeat, reportLeave, saveAnswers } from "@/app/exam/actions";
import { Icon } from "@/components/icons";
import { countWords } from "@/lib/scoring";
import { ListeningPlayer, recordingUnderWay } from "./ListeningPlayer";
import { OptionOrderContext, QuestionGroups, ShownNumbersContext, useShownNumber } from "./QuestionGroups";

/** How often answers are saved while the student works. */
const AUTOSAVE_MS = 10_000;
import { ReadingPassage } from "./ReadingPassage";
import { MicCheck } from "./MicCheck";
import { SpeakingQuestion } from "./SpeakingQuestion";
import { inSystemPrompt } from "./focus-guard";
import { type ExamPart, type ExamProps, PREFIX } from "./types";
import type { SectionKey } from "@/db/schema";

type Theme = "standard" | "dark" | "yellow";
type Settings = { theme: Theme; zoom: number; volume: number };
const DEFAULT_SETTINGS: Settings = { theme: "standard", zoom: 1, volume: 0.8 };
const SECTION_NAME = {
  listening: "Listening",
  reading: "Reading",
  grammar: "Grammar",
  vocabulary: "Vocabulary",
  mcq: "Multiple Choice",
  writing: "Writing",
  speaking: "Speaking",
} as const;

const FORMAT_NAME = { ielts: "IELTS Academic", general: "General English", academic: "Academic English", education: "Education Society" } as const;
/** An Education Society exam has its own names for its sections. */
const EDUCATION_NAME: Partial<Record<ExamProps["section"], string>> = { vocabulary: "Words", mcq: "Test", writing: "Reflection" };
const nameOf = ({ section, format }: Pick<ExamProps, "section" | "format">) =>
  (format === "education" && EDUCATION_NAME[section]) || SECTION_NAME[section];

/** "Write 70–100 words." / "Write at least 250 words."; nothing when any length will do. */
function wordLimit(task: { minWords: number; maxWords?: number }) {
  if (!task.minWords) return task.maxWords ? `Write up to ${task.maxWords} words.` : "";
  return task.maxWords ? `Write ${task.minWords}–${task.maxWords} words.` : `Write at least ${task.minWords} words.`;
}

/* ------------------------------------------------------------------ */
/* Small hooks                                                          */
/* ------------------------------------------------------------------ */

function useStoredState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const loaded = useRef(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from localStorage
      if (raw) setValue(JSON.parse(raw) as T);
    } catch {}
    loaded.current = true;
  }, [key]);
  useEffect(() => {
    if (loaded.current) localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue] as const;
}

/**
 * Milliseconds left (null before the section starts), corrected for the
 * difference between server and browser clocks. Derived from a ticking
 * "now" so it is never stale when the deadline first appears.
 */
function useRemaining(deadline: number | null, serverNow: number): number | null {
  const [offset] = useState(() => serverNow - Date.now());
  const [now, setNow] = useState(() => serverNow);
  useEffect(() => {
    if (!deadline) return;
    const tick = () => setNow(Date.now() + offset);
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [deadline, offset]);
  return deadline ? Math.max(0, deadline - now) : null;
}

/** True on screens wide enough for two panes side by side (md and up). */
function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(min-width: 768px)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(min-width: 768px)").matches,
    () => true,
  );
}

/** Close a popover on Esc or a click outside it, and give focus back to its trigger. */
function useDismiss(open: boolean, close: () => void, box: React.RefObject<HTMLElement | null>, trigger: React.RefObject<HTMLElement | null>) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeRef.current();
        trigger.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !trigger.current?.contains(t)) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, box, trigger]);
}

/** Forget what this browser kept for a section, or with "exam:12" for the whole attempt. */
function clearStored(prefix: string) {
  for (const key of Object.keys(localStorage)) if (key.startsWith(`${prefix}:`)) localStorage.removeItem(key);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function formatClock(ms: number) {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Shell                                                                */
/* ------------------------------------------------------------------ */

export function ExamShell(props: ExamProps) {
  const { attemptId, section, deadline } = props;
  const prefix = PREFIX[section];
  const storagePrefix = `exam:${attemptId}:${section}`;

  const [settings, setSettings] = useStoredState<Settings>("exam:settings", DEFAULT_SETTINGS);
  const [answers, setAnswers] = useState<Record<string, string>>(props.answers);
  const [flagList, setFlagList] = useStoredState<number[]>(`${storagePrefix}:flags`, []);
  const flagged = useMemo(() => new Set(flagList), [flagList]);
  const [storedPart, setActivePart] = useStoredState(`${storagePrefix}:part`, 0);
  const [currentQ, setCurrentQ] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Phones show one pane at a time (Reading: passage or questions; Writing: task or answer).
  const [mobilePane, setMobilePane] = useState<"left" | "right">("left");
  const [timeUp, setTimeUp] = useState(false);
  // With one clock for the whole exam the next section opens at once, except where the student has to put on a
  // headset or test the microphone first (the clock runs on meanwhile).
  // Once is enough: coming back to the section later opens it at once.
  const [ready, setReady] = useStoredState(`${storagePrefix}:ready`, !(props.wholeExam && props.sectionNumber > 1 && (section === "listening" || section === "speaking")));
  const [pending, startTransition] = useTransition();

  const remaining = useRemaining(deadline, props.serverNow);

  // Listening, Grammar and Vocabulary are all lists of question groups.
  const questionParts = props.listening?.parts ?? props.questions?.parts;

  const parts: ExamPart[] = useMemo(() => {
    const qp = props.listening?.parts ?? props.questions?.parts;
    if (qp)
      return qp.map((p, i) => ({
        label: p.title || `Part ${i + 1}`,
        numbers: p.groups.flatMap((g) => g.questions.map((q) => q.n)),
      }));
    if (props.reading)
      return props.reading.passages.map((p, i) => ({
        label: `Part ${i + 1}`,
        numbers: p.groups.flatMap((g) => g.questions.map((q) => q.n)),
      }));
    if (props.speaking)
      return props.speaking.parts.map((p, i) => ({
        label: p.title || `Part ${i + 1}`,
        numbers: p.questions.map((q) => q.n),
      }));
    return (props.writing?.tasks ?? []).map((_, i) => ({ label: `Part ${i + 1}`, numbers: [i + 1] }));
  }, [props.listening, props.questions, props.reading, props.writing, props.speaking]);

  const activePart = Math.min(storedPart, parts.length - 1);
  const allNumbers = useMemo(() => parts.flatMap((p) => p.numbers), [parts]);
  const isAnswered = useCallback((n: number) => Boolean(answers[`${prefix}${n}`]?.trim()), [answers, prefix]);
  const unanswered = allNumbers.filter((n) => !isAnswered(n)).length;

  /* ---------- autosave ---------- */
  const answersRef = useRef(answers);
  const dirty = useRef(false);

  // A failed save (lost connection) is retried by itself: 5 s, 10 s, 20 s, then every 30 s.
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failures = useRef(0);
  const [retryTick, setRetryTick] = useState(0);
  // A failed request (no connection), as opposed to the server refusing a save for a closed section.
  const [offline, setOffline] = useState(false);
  const flush = useCallback(async (): Promise<void> => {
    if (!dirty.current) return;
    dirty.current = false;
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    setSaveState("saving");
    let res: Awaited<ReturnType<typeof saveAnswers>>;
    try {
      res = await saveAnswers(attemptId, section, answersRef.current);
    } catch {
      dirty.current = true;
      failures.current += 1;
      setSaveState("error");
      const wait = Math.min(30_000, 5_000 * 2 ** (failures.current - 1));
      setOffline(true);
      retryTimer.current = setTimeout(() => {
        retryTimer.current = null;
        setRetryTick((n) => n + 1);
      }, wait);
      return;
    }
    // The server answered. ok:false means the section has closed (its time is over): retrying cannot help.
    failures.current = 0;
    setOffline(false);
    setSaveState(res.ok ? "saved" : "error");
  }, [attemptId, section]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a retry timer or the "online" event fired
    if (retryTick > 0) void flush();
  }, [retryTick, flush]);
  // Coming back online saves at once instead of waiting for the next retry.
  useEffect(() => {
    const onOnline = () => setRetryTick((n) => n + 1);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  // At most one save every AUTOSAVE_MS while the student works (not one per keystroke), so a
  // full exam room doesn't flood the server. Leaving the page and finishing save at once.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    answersRef.current = answers;
    if (!dirty.current || saveTimer.current) return;
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      void flush();
    }, AUTOSAVE_MS);
  }, [answers, flush]);
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (retryTimer.current) clearTimeout(retryTimer.current);
    },
    [],
  );

  /* ---------- leaving the exam page ---------- */
  // Switching to another tab or program while the clock runs is counted and shown to the teacher.
  // A hidden page counts at once. Losing focus counts only after 2 seconds away, so a stray click on
  // the taskbar or a notification does not; the browser's own permission prompts never count.
  const [leftCount, setLeftCount] = useState(props.leftCount ?? 0);
  const [leaveNoticeSeen, setLeaveNoticeSeen] = useState(false);
  useEffect(() => {
    if (deadline == null) return;
    let away = !document.hasFocus() || document.visibilityState === "hidden";
    let pending: ReturnType<typeof setTimeout> | undefined;
    const leave = () => {
      clearTimeout(pending);
      if (away) return;
      away = true;
      setLeftCount((c) => c + 1);
      reportLeave(attemptId).catch(() => {});
    };
    const onBlur = () => {
      if (inSystemPrompt()) return;
      clearTimeout(pending);
      pending = setTimeout(() => {
        if (!document.hasFocus() && !inSystemPrompt()) leave();
      }, 2000);
    };
    const back = () => {
      clearTimeout(pending);
      away = false;
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? leave() : back());
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(pending);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [attemptId, deadline]);

  // While the clock runs and the page is in view, tell the server the student is still here once a minute,
  // so the teacher's Live page shows them as active while they read or listen.
  useEffect(() => {
    if (deadline == null) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") heartbeat(attemptId).catch(() => {});
    }, 60_000);
    return () => clearInterval(id);
  }, [attemptId, deadline]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [flush]);

  const setAnswer = useCallback((key: string, value: string) => {
    dirty.current = true;
    setAnswers((prev) => ({ ...prev, [key]: value }));
  }, []);

  /* ---------- speaking ---------- */
  // Recordings are saved by the upload itself, so they are only mirrored here (no autosave).
  const [recordingQ, setRecordingQ] = useState<number | null>(null);
  const stopRecording = useRef<(() => Promise<void>) | null>(null);
  const markRecorded = useCallback((n: number, file: string) => {
    setAnswers((prev) => ({ ...prev, [`S${n}`]: file }));
  }, []);
  const registerStop = useCallback((fn: (() => Promise<void>) | null) => {
    stopRecording.current = fn;
  }, []);

  /* ---------- finishing ---------- */
  const finish = useCallback(() => {
    setConfirmOpen(false);
    startTransition(async () => {
      dirty.current = false;
      try {
        // A speaking answer still being recorded is stopped and saved first.
        await stopRecording.current?.();
        await finishSection(attemptId, section, answersRef.current);
      } finally {
        clearStored(props.wholeExam ? `exam:${attemptId}` : storagePrefix);
      }
    });
  }, [attemptId, section, storagePrefix, props.wholeExam]);

  /* ---------- moving between sections (one clock for the whole exam) ---------- */
  const isLast = props.sectionNumber === props.totalSections;
  const [openingTo, setOpeningTo] = useState<SectionKey | null>(null);
  const [leavingAudioFor, setLeavingAudioFor] = useState<SectionKey | null>(null);
  const [audioStopped, setAudioStopped] = useState(false);
  const openSection = (to: SectionKey) => {
    setConfirmOpen(false);
    setLeavingAudioFor(null);
    setOpeningTo(to);
    startTransition(async () => {
      // A speaking answer still being recorded is stopped and saved first.
      await stopRecording.current?.();
      dirty.current = false;
      try {
        await goToSection(attemptId, section, to, answersRef.current);
      } catch (e) {
        unstable_rethrow(e);
        // No connection: stay here; saving keeps trying by itself and says so.
        dirty.current = true;
        setOpeningTo(null);
        void flush();
      }
    });
  };
  const askToOpen = (to: SectionKey) => {
    if (to === section) return;
    if (props.listening && !props.listening.classroomMode && recordingUnderWay(`${storagePrefix}:audio`)) setLeavingAudioFor(to);
    else openSection(to);
  };
  const sections = props.sections.map((s) => (s.section === section ? { ...s, answered: allNumbers.length - unanswered } : s));

  useEffect(() => {
    if (remaining !== null && remaining <= 0 && !timeUp) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the clock reaching zero
      setTimeUp(true);
      finish();
    }
  }, [deadline, remaining, timeUp, finish]);

  /* ---------- navigation ---------- */
  const goTo = useCallback(
    (n: number) => {
      const partIdx = parts.findIndex((p) => p.numbers.includes(n));
      if (partIdx >= 0) setActivePart(partIdx);
      setCurrentQ(n);
      setMobilePane("right");
      requestAnimationFrame(() => {
        const el = document.getElementById(section === "writing" ? `task-${n}` : `q-${n}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        (el?.querySelector("[data-q]") as HTMLElement | null)?.focus({ preventScroll: true });
      });
    },
    [parts, section, setActivePart],
  );

  const step = (dir: 1 | -1) => {
    const idx = currentQ == null ? -1 : allNumbers.indexOf(currentQ);
    const next = allNumbers[Math.min(allNumbers.length - 1, Math.max(0, idx + dir))];
    if (next != null) goTo(next);
  };

  // Keyboard: Alt+N next question, Alt+P previous (by key position, so any keyboard layout works).
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });
  useEffect(() => {
    if (deadline == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code === "KeyN") {
        e.preventDefault();
        stepRef.current(1);
      } else if (e.code === "KeyP") {
        e.preventDefault();
        stepRef.current(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deadline]);

  // Text size scales the whole exam (header, timer and navigator too), not just the questions.
  useEffect(() => {
    const html = document.documentElement;
    html.style.fontSize = settings.zoom === 1 ? "" : `${settings.zoom * 100}%`;
    return () => {
      html.style.fontSize = "";
    };
  }, [settings.zoom]);

  const toggleFlag = useCallback(
    (n: number) => setFlagList((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n])),
    [setFlagList],
  );

  /* ---------- render ---------- */
  return (
    <ShownNumbersContext value={props.shownNumbers}>
    <OptionOrderContext value={props.optionOrder}>
    <div
      // The exam is in English whatever the interface language, so screen readers use an English voice here.
      lang="en"
      // Nor may the browser translate it: the reading passage would no longer be in English.
      translate="no"
      className="exam-root notranslate flex h-dvh flex-col bg-exam-bg text-exam-fg"
      data-theme={settings.theme === "standard" ? undefined : settings.theme}
    >
      <Header
        {...props}
        remaining={remaining ?? 0}
        started={deadline != null}
        saveState={saveState}
        settings={settings}
        onSettings={setSettings}
        onFinish={() => (props.wholeExam && !isLast ? askToOpen(props.sections[props.sectionNumber].section) : setConfirmOpen(true))}
        finishing={pending}
      />

      {deadline != null && props.wholeExam && props.totalSections > 1 && (
        <SectionBar sections={sections} current={section} format={props.format} disabled={pending} onOpen={askToOpen} />
      )}

      {deadline != null && saveState === "error" && offline && (
        <div
          role="alert"
          className="flex items-start gap-3 border-b border-exam-danger-border bg-exam-danger-bg px-5 py-2.5 text-sm text-exam-danger"
        >
          <Icon name="cloudOff" className="mt-0.5 size-5" />
          <p>
            <strong>Your latest answers are not saved yet</strong> (no connection). Keep working and do not close
            this page: we will keep trying to save them.
          </p>
        </div>
      )}

      {deadline != null && leftCount > 0 && !leaveNoticeSeen && (
        <div role="status" className="flex items-start gap-3 border-b border-exam-border bg-exam-muted px-5 py-2.5 text-sm">
          <Icon name="alert" className="mt-0.5 size-5" />
          <p className="flex-1">
            You left the exam page {leftCount === 1 ? "once" : `${leftCount} times`}. Your teacher can see this. Stay
            on this page until you finish.
          </p>
          <button
            type="button"
            onClick={() => setLeaveNoticeSeen(true)}
            className="-my-1 min-h-9 shrink-0 rounded-md border border-exam-border px-3 font-medium hover:bg-exam-panel"
          >
            OK
          </button>
        </div>
      )}

      {deadline == null || !ready ? (
        <IntroScreen {...props} onReady={() => setReady(true)} />
      ) : (
        <>
          {props.listening?.classroomMode && (
            // Classroom mode: the recording comes from the room speakers, so there is no player here.
            <div className="flex items-center gap-2 border-b border-exam-border bg-exam-panel px-5 py-2.5 text-sm">
              <Icon name="speaker" />
              <span>
                The recording is played through the <strong>classroom speakers</strong>. Listen carefully and answer
                the questions.
              </span>
            </div>
          )}
          {props.listening && !props.listening.classroomMode && (
            <div className="flex items-center justify-between border-b border-exam-border bg-exam-panel px-5 py-2">
              <ListeningPlayer
                storageKey={`${storagePrefix}:audio`}
                audio={props.listening.audio}
                volume={settings.volume}
                onPartChange={setActivePart}
                stopped={audioStopped}
              />
              <label className="flex items-center gap-2 text-sm">
                <Icon name="speaker" />
                <span className="sr-only">Volume</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.volume}
                  onChange={(e) => setSettings({ ...settings, volume: Number(e.target.value) })}
                  className="w-28 accent-exam-accent"
                />
              </label>
            </div>
          )}

          <main className="min-h-0 flex-1">
            {questionParts && (
              <div className="exam-scroll h-full overflow-y-auto">
                {questionParts.map((part, i) => (
                  <div key={i} hidden={i !== activePart} className="mx-auto max-w-3xl px-6 py-8">
                    <h2 className="mb-6 rounded-lg bg-exam-muted px-4 py-3 font-bold">
                      {parts[i].label}
                      <span className="ml-2 font-normal text-exam-subtle">
                        Questions {Math.min(...parts[i].numbers)}–{Math.max(...parts[i].numbers)}
                      </span>
                    </h2>
                    <QuestionGroups
                      groups={part.groups}
                      prefix={prefix}
                      answers={answers}
                      flagged={flagged}
                      onAnswer={setAnswer}
                      onToggleFlag={toggleFlag}
                      onFocusQuestion={setCurrentQ}
                      notGiven={props.format === "ielts"}
                    />
                  </div>
                ))}
              </div>
            )}

            {props.reading &&
              props.reading.passages.map((passage, i) => (
                <SplitPane
                  key={i}
                  hidden={i !== activePart}
                  labels={["Passage", "Questions"]}
                  pane={mobilePane}
                  onPane={setMobilePane}
                  left={<ReadingPassage passage={passage} storageKey={`${storagePrefix}:highlights:${i}`} />}
                  right={
                    <div className="px-6 py-6">
                      <QuestionGroups
                        groups={passage.groups}
                        prefix={prefix}
                        answers={answers}
                        flagged={flagged}
                        onAnswer={setAnswer}
                        onToggleFlag={toggleFlag}
                        onFocusQuestion={setCurrentQ}
                        notGiven={props.format === "ielts"}
                      />
                    </div>
                  }
                />
              ))}

            {props.speaking && (
              <div className="exam-scroll h-full overflow-y-auto">
                {props.speaking.parts.map((part, i) => (
                  <div key={i} hidden={i !== activePart} className="mx-auto max-w-3xl px-6 py-8">
                    <h2 className="mb-4 rounded-lg bg-exam-muted px-4 py-3 font-bold">
                      {parts[i].label}
                      <span className="ml-2 font-normal text-exam-subtle">
                        {parts[i].numbers.length === 1
                          ? `Question ${parts[i].numbers[0]}`
                          : `Questions ${Math.min(...parts[i].numbers)}–${Math.max(...parts[i].numbers)}`}
                      </span>
                    </h2>
                    {part.instructions && (
                      <p className="mb-5 leading-relaxed whitespace-pre-line">{part.instructions}</p>
                    )}
                    <div className="space-y-4">
                      {part.questions.map((q) => (
                        <SpeakingQuestion
                          key={q.n}
                          attemptId={attemptId}
                          n={q.n}
                          prompt={q.prompt}
                          prepSeconds={part.prepSeconds}
                          answerSeconds={part.answerSeconds}
                          recorded={answers[`S${q.n}`]}
                          locked={recordingQ !== null && recordingQ !== q.n}
                          onActiveChange={setRecordingQ}
                          onRecorded={markRecorded}
                          registerStop={registerStop}
                          onFocus={setCurrentQ}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {props.writing &&
              props.writing.tasks.map((task, i) => (
                <SplitPane
                  key={i}
                  hidden={i !== activePart}
                  labels={["Task", "Your answer"]}
                  pane={mobilePane}
                  onPane={setMobilePane}
                  left={
                    <div className="exam-scroll h-full overflow-y-auto px-5 py-6 sm:px-8">
                      <h2 className="text-lg font-bold">Part {i + 1}</h2>
                      <p className="mt-1 text-sm text-exam-subtle">
                        {props.format === "ielts" &&
                          `You should spend about ${i === 0 && props.writing!.tasks.length > 1 ? 20 : 40} minutes on this task. `}
                        {wordLimit(task)}
                      </p>
                      <div className="mt-5 rounded-lg border border-exam-border bg-exam-panel p-5 leading-relaxed whitespace-pre-line">
                        {task.prompt}
                      </div>
                      {task.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element -- uploaded media of unknown size
                        <img
                          src={task.imageUrl}
                          alt={`Writing task ${i + 1} visual`}
                          className="mt-5 w-full rounded-lg border border-exam-border bg-white"
                        />
                      )}
                    </div>
                  }
                  right={
                    <WritingBox
                      n={i + 1}
                      value={answers[`W${i + 1}`] ?? ""}
                      minWords={task.minWords}
                      maxWords={task.maxWords}
                      onChange={(v) => setAnswer(`W${i + 1}`, v)}
                      onFocus={() => setCurrentQ(i + 1)}
                    />
                  }
                />
              ))}
          </main>

          <BottomNav
            parts={parts}
            activePart={activePart}
            currentQ={currentQ}
            isAnswered={isAnswered}
            flagged={flagged}
            isWriting={section === "writing"}
            onPart={(i) => {
              setActivePart(i);
              setCurrentQ(parts[i].numbers[0] ?? null);
              setMobilePane("left");
            }}
            onQuestion={goTo}
            onStep={step}
          />
        </>
      )}

      {confirmOpen && (
        <ConfirmFinish
          sectionName={nameOf(props)}
          unanswered={section === "writing" ? 0 : unanswered}
          unansweredNumbers={section === "writing" ? [] : allNumbers.filter((n) => !isAnswered(n))}
          flagged={flagList.length}
          isLast={isLast}
          otherSections={
            props.wholeExam
              ? sections.filter((s) => s.section !== section && s.answered < s.total).map((s) => ({ ...s, name: nameOf({ section: s.section, format: props.format }) }))
              : []
          }
          onOpenSection={openSection}
          remaining={remaining ?? 0}
          writingWords={
            section === "writing"
              ? (props.writing?.tasks ?? []).map((t, i) => ({
                  n: i + 1,
                  words: countWords(answers[`W${i + 1}`] ?? ""),
                  min: t.minWords,
                }))
              : []
          }
          onCancel={() => setConfirmOpen(false)}
          onConfirm={finish}
          onGoTo={goTo}
        />
      )}

      {leavingAudioFor && (
        <ExamDialog
          title="Leave Listening now?"
          cancelLabel="Keep listening"
          confirmLabel="Leave Listening"
          onCancel={() => setLeavingAudioFor(null)}
          onConfirm={() => {
            setAudioStopped(true);
            openSection(leavingAudioFor);
          }}
        >
          <p className="mt-3 text-sm">
            The recording is still playing. If you leave, it <strong>stops and you will not hear the rest</strong>. You can
            come back to the questions later.
          </p>
        </ExamDialog>
      )}

      {(pending || timeUp) && (
        <div className="animate-fade-in fixed inset-0 z-50 grid place-items-center bg-black/50 backdrop-blur-sm">
          <div className="animate-pop-in rounded-xl bg-exam-panel px-8 py-6 text-center shadow-2xl">
            <p className="text-lg font-bold">{timeUp ? "Time is up" : openingTo ? `Opening ${nameOf({ section: openingTo, format: props.format })}…` : "Submitting…"}</p>
            <p className="mt-1 text-sm text-exam-subtle">Your answers are being saved. Please wait.</p>
          </div>
        </div>
      )}
    </div>
    </OptionOrderContext>
    </ShownNumbersContext>
  );
}

/* ------------------------------------------------------------------ */
/* Header                                                               */
/* ------------------------------------------------------------------ */

function Header(
  props: ExamProps & {
    remaining: number;
    started: boolean;
    saveState: "idle" | "saving" | "saved" | "error";
    settings: Settings;
    onSettings: (s: Settings) => void;
    onFinish: () => void;
    finishing: boolean;
  },
) {
  const {
    testTitle,
    candidate,
    section,
    sectionNumber,
    totalSections,
    remaining,
    started,
    saveState,
    settings,
    onSettings,
    onFinish,
    finishing,
    wholeExam,
  } = props;
  const [menu, setMenu] = useState<"settings" | "help" | null>(null);
  const settingsBtn = useRef<HTMLButtonElement>(null);
  const helpBtn = useRef<HTMLButtonElement>(null);
  const settingsBox = useRef<HTMLDivElement>(null);
  const helpBox = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setMenu(null), []);
  useDismiss(menu === "settings", close, settingsBox, settingsBtn);
  useDismiss(menu === "help", close, helpBox, helpBtn);

  const minutesLeft = Math.ceil(remaining / 60000);
  const urgent = started && remaining <= 5 * 60_000;
  const critical = started && remaining <= 60_000;

  // Screen readers hear the time at 10, 5 and 1 minute left (the visual clock is not announced every second).
  const [announcement, setAnnouncement] = useState("");
  const announced = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (!started) return;
    for (const mark of [10, 5, 1]) {
      if (remaining <= mark * 60_000 && remaining > (mark - 1) * 60_000 && !announced.current.has(mark)) {
        announced.current.add(mark);
        setAnnouncement(`${plural(mark, "minute", "minutes")} left in ${wholeExam ? "the test" : "this section"}.`);
      }
    }
  }, [remaining, started, wholeExam]);

  const sectionShort = `${nameOf(props).slice(0, 1)} ${sectionNumber}/${totalSections}`;
  const iconBtn =
    "inline-flex min-h-10 items-center gap-2 rounded-lg border border-exam-border px-2.5 text-sm font-medium whitespace-nowrap hover:bg-exam-muted sm:px-3";

  return (
    <header className="relative z-30 flex h-16 shrink-0 items-center gap-2 border-b border-exam-border bg-exam-panel px-3 sm:gap-4 sm:px-5">
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <div className="flex min-w-0 items-center gap-3">
        {/* The platform's own mark, in the exam's colours. */}
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-exam-accent text-xs font-black text-exam-accent-fg">
          EP
        </span>
        <div className="hidden min-w-0 leading-tight sm:block">
          <p className="truncate text-sm font-semibold">{candidate.name}</p>
          <p className="truncate text-xs text-exam-subtle">
            {candidate.login} · {testTitle}
          </p>
        </div>
      </div>

      <div className="mx-auto flex items-center gap-2 sm:gap-3">
        <span className="hidden text-sm text-exam-subtle sm:inline">
          {nameOf(props)} · {sectionNumber}/{totalSections}
        </span>
        {/* With one clock the section buttons below already show this, and a phone has no room for both. */}
        {!(started && wholeExam && totalSections > 1) && (
          <span className="text-xs font-semibold whitespace-nowrap text-exam-subtle sm:hidden" aria-label={`${nameOf(props)}, section ${sectionNumber} of ${totalSections}`}>
            {sectionShort}
          </span>
        )}
        {started && (
          <div
            role="timer"
            aria-live="off"
            aria-label={`${plural(minutesLeft, "minute", "minutes")} remaining`}
            className={`rounded-full px-3 py-1.5 font-mono text-base font-bold tabular-nums transition sm:px-4 sm:text-lg ${
              critical
                ? "animate-pulse-soft bg-exam-danger text-exam-danger-bg"
                : urgent
                  ? "bg-exam-warn text-exam-panel"
                  : "bg-exam-muted"
            }`}
          >
            {formatClock(remaining)}
          </div>
        )}
        {started && <SaveState state={saveState} />}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <div className="relative">
          <button
            ref={helpBtn}
            type="button"
            onClick={() => setMenu((m) => (m === "help" ? null : "help"))}
            aria-expanded={menu === "help"}
            aria-label="Help"
            className={iconBtn}
          >
            <Icon name="help" />
            <span className="hidden lg:inline">Help</span>
          </button>
          {menu === "help" && (
            <div
              ref={helpBox}
              className="animate-pop-in exam-scroll absolute right-0 mt-2 max-h-[70dvh] w-[min(22rem,calc(100vw-1.5rem))] origin-top-right overflow-y-auto rounded-xl border border-exam-border bg-exam-panel p-4 text-sm shadow-xl"
            >
              <p className="font-semibold">Instructions: {nameOf(props)}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 leading-relaxed">
                {instructionsFor(props).map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              {props.help && (
                <div className="mt-3 rounded-lg border border-exam-border px-3 py-2 leading-relaxed">
                  <p className="font-semibold">{props.help.title}</p>
                  <p className="mt-1">{props.help.text}</p>
                </div>
              )}
              <p className="mt-3 text-exam-subtle">If something does not work, raise your hand and tell your teacher.</p>
            </div>
          )}
        </div>
        <div className="relative">
          <button
            ref={settingsBtn}
            type="button"
            onClick={() => setMenu((m) => (m === "settings" ? null : "settings"))}
            aria-expanded={menu === "settings"}
            aria-label="Settings"
            className={iconBtn}
          >
            <Icon name="sliders" />
            <span className="hidden lg:inline">Settings</span>
          </button>
          {menu === "settings" && (
            <div
              ref={settingsBox}
              className="animate-pop-in absolute right-0 mt-2 w-[min(19rem,calc(100vw-1.5rem))] origin-top-right rounded-xl border border-exam-border bg-exam-panel p-4 text-sm shadow-xl"
            >
              <p className="mb-2 font-semibold">Text size</p>
              <div className="mb-4 grid grid-cols-3 gap-1">
                {[
                  [1, "Standard"],
                  [1.15, "Large"],
                  [1.3, "X-Large"],
                ].map(([z, label]) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={settings.zoom === z}
                    onClick={() => onSettings({ ...settings, zoom: z as number })}
                    className={`min-h-10 rounded-md border px-1.5 ${
                      settings.zoom === z ? "border-exam-accent bg-exam-accent text-exam-accent-fg" : "border-exam-border"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mb-2 font-semibold">Colours</p>
              <div className="grid gap-1">
                {(
                  [
                    ["standard", "Black on white"],
                    ["dark", "White on black"],
                    ["yellow", "Yellow on black"],
                  ] as [Theme, string][]
                ).map(([t, label]) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={settings.theme === t}
                    onClick={() => onSettings({ ...settings, theme: t })}
                    className={`min-h-10 rounded-md border px-3 text-left ${
                      settings.theme === t ? "border-exam-accent bg-exam-accent text-exam-accent-fg" : "border-exam-border"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {section !== "writing" && section !== "speaking" && (
                <>
                  <p className="mt-4 mb-1 font-semibold">Keyboard</p>
                  <p className="text-exam-subtle">
                    <kbd className="rounded border border-exam-border px-1 font-mono text-xs">Alt</kbd> +{" "}
                    <kbd className="rounded border border-exam-border px-1 font-mono text-xs">N</kbd> next question ·{" "}
                    <kbd className="rounded border border-exam-border px-1 font-mono text-xs">Alt</kbd> +{" "}
                    <kbd className="rounded border border-exam-border px-1 font-mono text-xs">P</kbd> previous
                  </p>
                </>
              )}
            </div>
          )}
        </div>
        {started && (
          // Outlined, not filled: the most final action should not be the loudest thing on the screen.
          <button
            type="button"
            onClick={onFinish}
            disabled={finishing}
            className="inline-flex min-h-10 items-center rounded-lg border-2 border-exam-accent px-3 text-sm font-semibold whitespace-nowrap text-exam-accent transition hover:bg-exam-muted disabled:opacity-50 sm:px-4"
          >
            {sectionNumber === totalSections ? "Submit test" : wholeExam ? "Next section" : "Finish section"}
          </button>
        )}
      </div>
    </header>
  );
}

/** With one clock for the whole exam: every section, with how much of it is answered, to go to at any time. */
function SectionBar({
  sections,
  current,
  format,
  disabled,
  onOpen,
}: {
  sections: ExamProps["sections"];
  current: SectionKey;
  format: ExamProps["format"];
  disabled: boolean;
  onOpen: (to: SectionKey) => void;
}) {
  // On a phone the buttons scroll sideways: keep the open section's in view.
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    bar.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current]);
  return (
    <nav
      ref={bar}
      aria-label="Sections"
      className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-exam-border bg-exam-panel px-3 py-1.5 sm:px-5"
    >
      {sections.map(({ section, answered, total }) => {
        const active = section === current;
        return (
          <button
            key={section}
            type="button"
            onClick={() => onOpen(section)}
            disabled={disabled}
            aria-current={active ? "step" : undefined}
            className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-semibold whitespace-nowrap ${
              active ? "bg-exam-accent text-exam-accent-fg" : "border border-exam-border hover:bg-exam-muted"
            }`}
          >
            {nameOf({ section, format })}
            <span className={`text-xs font-normal tabular-nums ${active ? "" : "text-exam-subtle"}`}>
              {answered}/{total}
              <span className="sr-only"> answered</span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/** Saving state next to the clock, at every screen width (an icon alone on phones). */
function SaveState({ state }: { state: "idle" | "saving" | "saved" | "error" }) {
  if (state === "idle") return <span aria-live="polite" className="sr-only" />;
  const text = state === "saving" ? "Saving…" : state === "saved" ? "Saved" : "Not saved";
  return (
    <span
      aria-live="polite"
      className={`inline-flex items-center gap-1 text-xs font-medium ${state === "error" ? "text-exam-danger" : "text-exam-subtle"}`}
    >
      {state === "saved" && <Icon name="check" className="size-4" />}
      {state === "error" && <Icon name="cloudOff" className="size-4" />}
      {state === "saving" && <Icon name="clock" className="size-4" />}
      <span className="sr-only md:not-sr-only">{text}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Instructions screen                                                  */
/* ------------------------------------------------------------------ */

/** Instructions to candidates for a section; shown before Start and again under Help. */
function instructionsFor(props: ExamProps): string[] {
  const own = sectionInstructions(props);
  if (!props.wholeExam || props.totalSections === 1) return own;
  return [
    ...own,
    "You can move between the sections with the buttons at the top and change your answers until you submit or the time runs out.",
    ...(props.listening && !props.listening.classroomMode ? ["If you leave Listening while a recording is playing, the recording stops."] : []),
  ];
}

function sectionInstructions({ section, format, listening, writing }: ExamProps): string[] {
  const review = "Use the flag next to a question (Review) to mark it and come back to it later.";
  if (format === "education" && section === "vocabulary") {
    return [
      "Type the Uzbek translation of each word in the box.",
      "An answer without the apostrophe (o‘, g‘) is also accepted.",
      "You can change your answers at any time until the time runs out.",
      review,
    ];
  }
  const all: Record<typeof section, string[]> = {
    listening: listening?.classroomMode
      ? [
          "The recording is played through the classroom speakers. You do not need headphones.",
          "Press Start when your teacher tells you to. Your teacher will then start the recording.",
          "You will hear the recording ONCE only. Listen carefully and choose or type your answers.",
          "You can change your answers at any time until the time runs out.",
          review,
        ]
      : [
          "Put on your headphones and check the volume now.",
          "You will hear each recording ONCE only. The audio starts as soon as you press Start.",
          "Answer all the questions. You can change your answers at any time during the test.",
          "You can move between parts while the audio is playing.",
          review,
        ],
    reading: [
      "Answer all the questions.",
      "You can change your answers at any time during the test.",
      "Select text in a passage to highlight it. Tap or click a highlight to remove it.",
      review,
    ],
    grammar: [
      "Answer all the questions. Choose the correct option or type your answer in the box.",
      "Where you are asked to write a sentence, type the whole sentence.",
      "You can change your answers at any time until the time runs out.",
      review,
    ],
    vocabulary: [
      "Answer all the questions. Choose the correct option or type your answer in the box.",
      "Check your spelling: answers are marked automatically.",
      "You can change your answers at any time until the time runs out.",
      review,
    ],
    mcq: [
      "Answer all the questions. Choose one option for each question.",
      "You can change your answers at any time until the time runs out.",
      review,
    ],
    writing: [
      writing && writing.tasks.length > 1 ? "Answer both parts." : "Answer the task.",
      writing?.tasks[0] ? wordLimit(writing.tasks[0]) : "",
      "You can change your answer at any time until the time runs out.",
      "Spell-check is turned off. A word count is shown below your answer.",
    ].filter(Boolean),
    speaking: [
      "Put on your headset and make sure the microphone is close to your mouth.",
      "Read each question, press Start recording and answer aloud in English.",
      "Recording stops by itself when the time for that question is over, or you can press Stop.",
      "Some questions give you time to prepare first. Recording then starts automatically.",
      "You can listen to your answer and record it again until the section ends.",
      "Your teacher will listen to your recordings and give your Speaking score.",
    ],
  };
  return all[section];
}

function IntroScreen({ onReady, ...props }: ExamProps & { onReady: () => void }) {
  const { attemptId, section, durationMinutes, format, help, listening, questions, reading, writing, speaking } = props;
  const [pending, startTransition] = useTransition();
  const qParts = listening?.parts ?? questions?.parts;
  const questionCount = qParts
    ? qParts.reduce((s, p) => s + p.groups.reduce((a, g) => a + g.questions.length, 0), 0)
    : reading
      ? reading.passages.reduce((s, p) => s + p.groups.reduce((a, g) => a + g.questions.length, 0), 0)
      : speaking
        ? speaking.parts.reduce((s, p) => s + p.questions.length, 0)
        : (writing?.tasks.length ?? 0);

  return (
    <main className="exam-scroll grid flex-1 place-items-center overflow-y-auto p-4 sm:p-6">
      <div className="w-full max-w-2xl">
        {/* Until the timer starts the student can still step back to the test list. */}
        {props.sectionNumber === 1 && (
          <Link
            href="/student"
            className="mb-3 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-exam-subtle hover:bg-exam-muted hover:text-exam-fg"
          >
            <Icon name="arrowLeft" className="size-4" />
            My tests
          </Link>
        )}
        <div className="rounded-2xl border border-exam-border bg-exam-panel p-6 shadow-sm sm:p-8">
          <h1 className="text-3xl font-bold">{nameOf(props)}</h1>
          <p className="mt-2 text-sm text-exam-subtle">
            {FORMAT_NAME[format]} · Section {props.sectionNumber} of{" "}
            {props.totalSections}
          </p>
          <div className="mt-4 flex gap-6 text-sm">
            <span>
              <strong className="text-lg">{durationMinutes}</strong> {durationMinutes === 1 ? "minute" : "minutes"}
              {props.wholeExam && props.totalSections > 1 && " for the whole test"}
            </span>
            <span>
              <strong className="text-lg">{questionCount}</strong>{" "}
              {section === "writing" ? (questionCount === 1 ? "task" : "tasks") : questionCount === 1 ? "question" : "questions"}
            </span>
          </div>
          <h2 className="mt-6 font-bold">Instructions to candidates</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed">
            {instructionsFor(props).map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          {help && (
            <div className="mt-5 rounded-lg border border-exam-border px-4 py-3 text-sm leading-relaxed">
              <p className="font-semibold">{help.title}</p>
              <p className="mt-1">{help.text}</p>
              <p className="mt-1">{help.timer}</p>
            </div>
          )}
          {section === "speaking" && <MicCheck />}
          <p className="mt-6 rounded-lg bg-exam-muted px-4 py-3 text-sm">
            {props.deadline != null ? (
              <>The timer is running.</>
            ) : (
              <>
                The timer starts when you press <strong>Start</strong>
                {props.wholeExam && props.totalSections > 1 && " and runs through all the sections without stopping"}.
              </>
            )}{" "}
            When time runs out, your answers are submitted automatically. Stay on this page until you finish: leaving it (another tab or program) is recorded.
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() => (props.deadline != null ? onReady() : startTransition(() => beginSection(attemptId, section)))}
            className="mt-6 w-full rounded-xl bg-exam-accent py-3.5 text-lg font-semibold text-exam-accent-fg transition hover:opacity-90 disabled:opacity-60"
          >
            {pending ? "Starting…" : `Start ${nameOf(props)}`}
          </button>
        </div>
      </div>
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Layout pieces                                                        */
/* ------------------------------------------------------------------ */

function SplitPane({
  left,
  right,
  hidden,
  labels,
  pane,
  onPane,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
  hidden: boolean;
  /** Tab names on phones, e.g. ["Passage", "Questions"]. */
  labels: [string, string];
  pane: "left" | "right";
  onPane: (p: "left" | "right") => void;
}) {
  const wide = useWide();
  const [ratio, setRatio] = useState(0.5);
  const box = useRef<HTMLDivElement>(null);

  function startDrag(e: React.PointerEvent) {
    e.preventDefault();
    const move = (ev: PointerEvent) => {
      const rect = box.current!.getBoundingClientRect();
      setRatio(Math.min(0.75, Math.max(0.25, (ev.clientX - rect.left) / rect.width)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function onSeparatorKey(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.05;
    if (e.key === "ArrowLeft") setRatio((r) => Math.max(0.25, r - step));
    else if (e.key === "ArrowRight") setRatio((r) => Math.min(0.75, r + step));
    else if (e.key === "Home") setRatio(0.25);
    else if (e.key === "End") setRatio(0.75);
    else return;
    e.preventDefault();
  }

  // Phones: one pane at a time, switched with two tabs (both stay mounted, so highlights and drafts survive).
  if (!wide) {
    return (
      <div hidden={hidden} className="h-full">
        <div className="flex h-full flex-col">
          <div role="tablist" className="flex shrink-0 gap-1 border-b border-exam-border bg-exam-panel px-3 pt-2">
            {(["left", "right"] as const).map((p, i) => (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={pane === p}
                onClick={() => onPane(p)}
                className={`min-h-11 flex-1 border-b-2 px-3 text-sm font-semibold ${
                  pane === p ? "border-exam-accent text-exam-fg" : "border-transparent text-exam-subtle"
                }`}
              >
                {labels[i]}
              </button>
            ))}
          </div>
          <div hidden={pane !== "left"} className="min-h-0 flex-1 bg-exam-panel">
            {left}
          </div>
          <div hidden={pane !== "right"} className="exam-scroll min-h-0 flex-1 overflow-y-auto">
            {right}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={box} hidden={hidden} className="h-full">
      <div className="flex h-full">
        <div style={{ width: `${ratio * 100}%` }} className="min-w-0 bg-exam-panel">
          {left}
        </div>
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`Resize panels: ${labels[0]} and ${labels[1]}`}
          aria-valuemin={25}
          aria-valuemax={75}
          aria-valuenow={Math.round(ratio * 100)}
          onPointerDown={startDrag}
          onKeyDown={onSeparatorKey}
          className="group relative w-2 shrink-0 cursor-col-resize bg-exam-muted focus-visible:outline-2 focus-visible:outline-exam-accent"
        >
          <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-exam-border group-hover:w-1 group-hover:bg-exam-accent" />
          <span className="absolute top-1/2 left-1/2 grid h-10 w-4 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-exam-border bg-exam-panel text-exam-subtle">
            <Icon name="grip" className="size-3.5" />
          </span>
        </div>
        <div className="exam-scroll min-w-0 flex-1 overflow-y-auto">{right}</div>
      </div>
    </div>
  );
}

function WritingBox({
  n,
  value,
  minWords,
  maxWords,
  onChange,
  onFocus,
}: {
  n: number;
  value: string;
  minWords: number;
  maxWords?: number;
  onChange: (v: string) => void;
  onFocus: () => void;
}) {
  const words = countWords(value);
  const outside = words < minWords || (maxWords != null && words > maxWords);
  // Only text taken from this answer may be pasted back (moving a sentence); nothing from outside.
  const own = useRef("");
  const [refused, setRefused] = useState(false);
  const keepOwn = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const box = e.currentTarget;
    own.current = box.value.slice(box.selectionStart, box.selectionEnd);
  };
  const sameText = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
  return (
    <div id={`task-${n}`} className="flex h-full flex-col p-3 sm:p-5">
      <textarea
        data-q={n}
        value={value}
        onChange={(e) => {
          setRefused(false);
          onChange(e.target.value);
        }}
        onCopy={keepOwn}
        onCut={keepOwn}
        onPaste={(e) => {
          if (own.current && sameText(own.current, e.clipboardData.getData("text"))) return;
          e.preventDefault();
          setRefused(true);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setRefused(true);
        }}
        onFocus={onFocus}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        aria-label={`Answer for writing part ${n}`}
        placeholder="Type your answer here…"
        className="min-h-0 flex-1 resize-none rounded-xl border border-exam-border bg-exam-panel p-4 text-base leading-relaxed focus:outline-2 focus:outline-exam-accent sm:p-5"
      />
      <p role="alert" className="text-sm font-semibold text-exam-danger">
        {refused && <span className="mt-2 block">Pasting text is not allowed. Type your answer yourself.</span>}
      </p>
      <div className="mt-2 flex justify-between text-sm">
        <span className="text-exam-subtle">
          {!minWords ? (maxWords ? `Up to ${maxWords} words` : "") : maxWords ? `${minWords}–${maxWords} words` : `Minimum ${minWords} words`}
        </span>
        <span className={`font-semibold tabular-nums ${outside ? "text-exam-warn" : "text-exam-ok"}`}>
          Word count: {words}
        </span>
      </div>
    </div>
  );
}

function BottomNav({
  parts,
  activePart,
  currentQ,
  isAnswered,
  flagged,
  isWriting,
  onPart,
  onQuestion,
  onStep,
}: {
  parts: ExamPart[];
  activePart: number;
  currentQ: number | null;
  isAnswered: (n: number) => boolean;
  flagged: Set<number>;
  isWriting: boolean;
  onPart: (i: number) => void;
  onQuestion: (n: number) => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const shown = useShownNumber();
  return (
    <nav
      aria-label="Question navigation"
      className="flex shrink-0 items-stretch gap-2 border-t border-exam-border bg-exam-panel px-3 py-2"
    >
      <div className="flex min-w-0 flex-1 items-stretch gap-2 overflow-x-auto">
        {parts.map((part, i) => {
          const active = i === activePart;
          const done = part.numbers.filter(isAnswered).length;
          return (
            <div
              key={i}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 ${
                active ? "bg-exam-muted" : "hover:bg-exam-muted/60"
              }`}
            >
              <button type="button" onClick={() => onPart(i)} className="-my-1.5 min-h-11 px-1 text-sm font-bold whitespace-nowrap">
                {part.label}
              </button>
              {active && !isWriting ? (
                <div className="flex gap-1">
                  {part.numbers.map((n) => {
                    const answered = isAnswered(n);
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => onQuestion(n)}
                        aria-label={`Question ${shown(n)}${answered ? ", answered" : ""}${flagged.has(n) ? ", marked for review" : ""}`}
                        // 32 px squares, packed 4 px apart: the hit area grows up and down only (44 px), never into a neighbour.
                        className={`relative size-8 rounded-md border text-sm font-semibold tabular-nums transition before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] active:scale-95 motion-reduce:active:scale-100 ${
                          answered
                            ? "border-exam-accent bg-exam-accent text-exam-accent-fg"
                            : "border-exam-border bg-exam-panel hover:border-exam-accent"
                        } ${currentQ === n ? "ring-2 ring-exam-accent ring-offset-1 ring-offset-exam-panel" : ""} ${
                          flagged.has(n) ? "rounded-full" : ""
                        }`}
                      >
                        {shown(n)}
                        {flagged.has(n) && (
                          <span className="absolute -top-1 -right-1 size-2.5 rounded-full border border-exam-panel bg-exam-flag" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="text-xs whitespace-nowrap text-exam-subtle">
                  {isWriting ? (done ? "written" : "not started") : `${done} of ${part.numbers.length}`}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {!isWriting && (
        <div className="flex shrink-0 gap-1">
          <button
            type="button"
            onClick={() => onStep(-1)}
            aria-label="Previous question"
            title="Previous question (Alt+P)"
            className="grid size-11 place-items-center rounded-lg border border-exam-border hover:bg-exam-muted"
          >
            <Icon name="arrowLeft" />
          </button>
          <button
            type="button"
            onClick={() => onStep(1)}
            aria-label="Next question"
            title="Next question (Alt+N)"
            className="grid size-11 place-items-center rounded-lg bg-exam-accent text-exam-accent-fg hover:opacity-90"
          >
            <Icon name="arrowRight" />
          </button>
        </div>
      )}
    </nav>
  );
}

/** A question over the exam page, with the safe choice first. */
function ExamDialog({
  title,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
  children,
}: {
  title: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // The clock re-renders this dialog twice a second; keep the latest handler without re-running the effect.
  const cancelHandler = useRef(onCancel);
  useEffect(() => {
    cancelHandler.current = onCancel;
  });

  // The safe choice gets focus (Enter must never finish a section by accident); Esc closes; Tab stays inside.
  useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelHandler.current();
      }
      if (e.key === "Tab") {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      returnTo?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="finish-title"
      className="animate-fade-in fixed inset-0 z-40 grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onCancel()}
    >
      <div ref={dialogRef} className="animate-pop-in w-full max-w-md rounded-2xl border border-exam-border bg-exam-panel p-6 shadow-2xl">
        <h2 id="finish-title" className="text-xl font-bold">
          {title}
        </h2>
        {children}
        <div className="mt-6 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-exam-border px-4 py-2 font-medium hover:bg-exam-muted focus:outline-2 focus:outline-exam-accent"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-lg bg-exam-accent px-4 py-2 font-semibold text-exam-accent-fg hover:opacity-90 focus:outline-2 focus:outline-offset-2 focus:outline-exam-accent"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function ConfirmFinish({
  sectionName,
  unanswered,
  flagged,
  unansweredNumbers,
  isLast,
  otherSections,
  remaining,
  writingWords,
  onCancel,
  onConfirm,
  onGoTo,
  onOpenSection,
}: {
  sectionName: string;
  unanswered: number;
  flagged: number;
  unansweredNumbers: number[];
  isLast: boolean;
  /** Sections the student can still go back to, with something left to answer. */
  otherSections: { section: SectionKey; name: string; answered: number; total: number }[];
  remaining: number;
  writingWords: { n: number; words: number; min: number }[];
  onCancel: () => void;
  onConfirm: () => void;
  onGoTo: (n: number) => void;
  onOpenSection: (to: SectionKey) => void;
}) {
  const shown = useShownNumber();
  const timeLeft = formatClock(remaining);
  const minutes = Math.ceil(remaining / 60000);

  return (
    <ExamDialog
      title={isLast ? "Submit your test?" : `Finish the ${sectionName} section?`}
      cancelLabel="Go back"
      confirmLabel={isLast ? "Submit test" : "Finish section"}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      {remaining > 0 && (
        <p className="mt-2 rounded-lg bg-exam-muted px-3 py-2 text-sm font-medium">
          You still have <span className="font-mono font-bold">{timeLeft}</span> ({minutes} minute{minutes !== 1 ? "s" : ""}) remaining.
        </p>
      )}
      <ul className="mt-3 space-y-1 text-sm">
        {otherSections.map((s) => (
          <li key={s.section} className="text-exam-warn">
            •{" "}
            <button
              type="button"
              onClick={() => onOpenSection(s.section)}
              className="font-semibold text-exam-accent underline underline-offset-2"
            >
              {s.name}
            </button>
            : {s.total - s.answered} of {s.total} not answered
          </li>
        ))}
        {unanswered > 0 && (
          <li className="text-exam-warn">
            • {unanswered} question{unanswered !== 1 ? "s" : ""} not answered{otherSections.length > 0 && " in this section"}
            {unansweredNumbers.length <= 10 && (
              <span className="ml-1">
                ({unansweredNumbers.map((n, i) => (
                  <span key={n}>
                    {i > 0 && ", "}
                    <button
                      type="button"
                      onClick={() => { onCancel(); onGoTo(n); }}
                      className="font-semibold text-exam-accent underline underline-offset-2"
                    >
                      Q{shown(n)}
                    </button>
                  </span>
                ))})
              </span>
            )}
          </li>
        )}
        {flagged > 0 && <li>• {flagged} question{flagged !== 1 ? "s" : ""} marked for review</li>}
        {writingWords.map((w) => (
          <li key={w.n} className={w.words < w.min ? "text-exam-warn" : ""}>
            • Part {w.n}: {w.words} word{w.words !== 1 ? "s" : ""} {w.words < w.min ? `(minimum ${w.min})` : ""}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-exam-subtle">
        {isLast ? "You will not be able to change your answers after this." : "You will not be able to return to this section."}
      </p>
    </ExamDialog>
  );
}
