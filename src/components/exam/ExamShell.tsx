"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { beginSection, finishSection, reportLeave, saveAnswers } from "@/app/exam/actions";
import { countWords } from "@/lib/scoring";
import { ListeningPlayer } from "./ListeningPlayer";
import { OptionOrderContext, QuestionGroups } from "./QuestionGroups";

/** How often answers are saved while the student works. */
const AUTOSAVE_MS = 10_000;
import { ReadingPassage } from "./ReadingPassage";
import { MicCheck } from "./MicCheck";
import { SpeakingQuestion } from "./SpeakingQuestion";
import { type ExamPart, type ExamProps, PREFIX } from "./types";

type Theme = "standard" | "dark" | "yellow";
type Settings = { theme: Theme; zoom: number; volume: number };
const DEFAULT_SETTINGS: Settings = { theme: "standard", zoom: 1, volume: 0.8 };
const SECTION_NAME = {
  listening: "Listening",
  reading: "Reading",
  grammar: "Grammar",
  vocabulary: "Vocabulary",
  writing: "Writing",
  speaking: "Speaking",
} as const;

/** "Write 70–100 words." / "Write at least 250 words." */
function wordLimit(task: { minWords: number; maxWords?: number }) {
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
  const [activePart, setActivePart] = useState(0);
  const [currentQ, setCurrentQ] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [timeUp, setTimeUp] = useState(false);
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

  const allNumbers = useMemo(() => parts.flatMap((p) => p.numbers), [parts]);
  const isAnswered = useCallback((n: number) => Boolean(answers[`${prefix}${n}`]?.trim()), [answers, prefix]);
  const unanswered = allNumbers.filter((n) => !isAnswered(n)).length;

  /* ---------- autosave ---------- */
  const answersRef = useRef(answers);
  const dirty = useRef(false);

  const flush = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    setSaveState("saving");
    try {
      const res = await saveAnswers(attemptId, section, answersRef.current);
      setSaveState(res.ok ? "saved" : "error");
    } catch {
      dirty.current = true;
      setSaveState("error");
    }
  }, [attemptId, section]);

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
    },
    [],
  );

  /* ---------- leaving the exam page ---------- */
  // Switching to another tab or program while the clock runs is counted and shown to the teacher.
  const [leftCount, setLeftCount] = useState(props.leftCount ?? 0);
  useEffect(() => {
    if (deadline == null) return;
    let away = !document.hasFocus() || document.visibilityState === "hidden";
    const leave = () => {
      if (away) return;
      away = true;
      setLeftCount((c) => c + 1);
      reportLeave(attemptId).catch(() => {});
    };
    const back = () => {
      away = false;
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? leave() : back());
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", onVisibility);
    };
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
        localStorage.removeItem(`${storagePrefix}:flags`);
        localStorage.removeItem(`${storagePrefix}:audio`);
      }
    });
  }, [attemptId, section, storagePrefix]);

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
      requestAnimationFrame(() => {
        const el = document.getElementById(section === "writing" ? `task-${n}` : `q-${n}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        (el?.querySelector("[data-q]") as HTMLElement | null)?.focus({ preventScroll: true });
      });
    },
    [parts, section],
  );

  const step = (dir: 1 | -1) => {
    const idx = currentQ == null ? -1 : allNumbers.indexOf(currentQ);
    const next = allNumbers[Math.min(allNumbers.length - 1, Math.max(0, idx + dir))];
    if (next != null) goTo(next);
  };

  const toggleFlag = useCallback(
    (n: number) => setFlagList((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n])),
    [setFlagList],
  );

  /* ---------- render ---------- */
  return (
    <OptionOrderContext value={props.optionOrder}>
    <div
      className="exam-root flex h-dvh flex-col bg-exam-bg text-exam-fg"
      data-theme={settings.theme === "standard" ? undefined : settings.theme}
    >
      <Header
        {...props}
        remaining={remaining ?? 0}
        started={deadline != null}
        saveState={saveState}
        settings={settings}
        onSettings={setSettings}
        onFinish={() => setConfirmOpen(true)}
        finishing={pending}
      />

      {deadline != null && leftCount > 0 && (
        <div role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-800">
          You left the exam page {leftCount === 1 ? "once" : `${leftCount} times`}. This is recorded and your
          teacher will see it. Stay on this page until you finish.
        </div>
      )}

      {deadline == null ? (
        <IntroScreen {...props} />
      ) : (
        <>
          {props.listening?.classroomMode && (
            // Classroom mode: the recording comes from the room speakers, so there is no player here.
            <div className="flex items-center gap-2 border-b border-exam-border bg-exam-panel px-5 py-2.5 text-sm">
              <span aria-hidden>🔊</span>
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
              />
              <label className="flex items-center gap-2 text-sm">
                <span aria-hidden>🔊</span>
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

          <main className="min-h-0 flex-1" style={{ zoom: settings.zoom }}>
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
                  left={<ReadingPassage passage={passage} />}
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
                  left={
                    <div className="exam-scroll h-full overflow-y-auto px-8 py-6">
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
            }}
            onQuestion={goTo}
            onStep={step}
          />
        </>
      )}

      {confirmOpen && (
        <ConfirmFinish
          sectionName={SECTION_NAME[section]}
          unanswered={section === "writing" ? 0 : unanswered}
          flagged={flagList.length}
          isLast={props.sectionNumber === props.totalSections}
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
        />
      )}

      {(pending || timeUp) && (
        <div className="animate-fade-in fixed inset-0 z-50 grid place-items-center bg-black/50 backdrop-blur-sm">
          <div className="animate-pop-in rounded-xl bg-exam-panel px-8 py-6 text-center shadow-2xl">
            <p className="text-lg font-bold">{timeUp ? "Time is up" : "Submitting section…"}</p>
            <p className="mt-1 text-sm text-exam-subtle">Your answers are being saved. Please wait.</p>
          </div>
        </div>
      )}
    </div>
    </OptionOrderContext>
  );
}

/* ------------------------------------------------------------------ */
/* Header                                                               */
/* ------------------------------------------------------------------ */

function Header({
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
}: ExamProps & {
  remaining: number;
  started: boolean;
  saveState: "idle" | "saving" | "saved" | "error";
  settings: Settings;
  onSettings: (s: Settings) => void;
  onFinish: () => void;
  finishing: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const minutesLeft = Math.ceil(remaining / 60000);
  const urgent = started && remaining <= 5 * 60_000;
  const critical = started && remaining <= 60_000;

  return (
    <header className="relative z-30 flex h-16 shrink-0 items-center gap-2 border-b border-exam-border bg-exam-panel px-3 sm:gap-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-exam-accent text-sm font-black text-exam-accent-fg">
          IE
        </span>
        {/* On a phone the timer and buttons need the room (the name would be cut to a letter or two anyway). */}
        <div className="hidden min-w-0 leading-tight sm:block">
          <p className="truncate text-sm font-semibold">{candidate.name}</p>
          <p className="truncate text-xs text-exam-subtle">
            {candidate.login} · {testTitle}
          </p>
        </div>
      </div>

      <div className="mx-auto flex items-center gap-3">
        <span className="hidden text-sm text-exam-subtle sm:inline">
          {SECTION_NAME[section]} · {sectionNumber}/{totalSections}
        </span>
        {started && (
          <div
            role="timer"
            aria-live="off"
            aria-label={`${minutesLeft} minutes remaining`}
            className={`rounded-full px-4 py-1.5 font-mono text-lg font-bold tabular-nums transition ${
              critical
                ? "animate-pulse-soft bg-red-600 text-white"
                : urgent
                  ? "bg-amber-400 text-black"
                  : "bg-exam-muted"
            }`}
          >
            {formatClock(remaining)}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        {started && (
          <span className="hidden w-20 text-right text-xs text-exam-subtle md:inline" aria-live="polite">
            {saveState === "saving" ? "Saving…" : saveState === "saved" ? "✓ Saved" : saveState === "error" ? "⚠ Not saved" : ""}
          </span>
        )}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            className="rounded-lg border border-exam-border px-3 py-2 text-sm font-medium whitespace-nowrap hover:bg-exam-muted"
          >
            Settings
          </button>
          {menuOpen && (
            <div className="animate-pop-in absolute right-0 mt-2 w-64 origin-top-right rounded-xl border border-exam-border bg-exam-panel p-4 text-sm shadow-xl">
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
                    onClick={() => onSettings({ ...settings, zoom: z as number })}
                    className={`rounded-md border px-2 py-1.5 ${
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
                    onClick={() => onSettings({ ...settings, theme: t })}
                    className={`rounded-md border px-3 py-1.5 text-left ${
                      settings.theme === t ? "border-exam-accent bg-exam-accent text-exam-accent-fg" : "border-exam-border"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {started && (
          <button
            type="button"
            onClick={onFinish}
            disabled={finishing}
            className="rounded-lg bg-exam-accent px-3 py-2 text-sm font-semibold whitespace-nowrap text-exam-accent-fg transition hover:opacity-90 disabled:opacity-50 sm:px-4"
          >
            {sectionNumber === totalSections ? "Submit test" : "Finish section"}
          </button>
        )}
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Instructions screen                                                  */
/* ------------------------------------------------------------------ */

function IntroScreen({
  attemptId,
  section,
  durationMinutes,
  format,
  help,
  listening,
  questions,
  reading,
  writing,
  speaking,
}: ExamProps) {
  const [pending, startTransition] = useTransition();
  const qParts = listening?.parts ?? questions?.parts;
  const questionCount = qParts
    ? qParts.reduce((s, p) => s + p.groups.reduce((a, g) => a + g.questions.length, 0), 0)
    : reading
      ? reading.passages.reduce((s, p) => s + p.groups.reduce((a, g) => a + g.questions.length, 0), 0)
      : speaking
        ? speaking.parts.reduce((s, p) => s + p.questions.length, 0)
        : (writing?.tasks.length ?? 0);

  const instructions: Record<typeof section, string[]> = {
    listening: listening?.classroomMode
      ? [
          "The recording is played through the classroom speakers. You do not need headphones.",
          "Press Start when your teacher tells you to. Your teacher will then start the recording.",
          "You will hear the recording ONCE only. Listen carefully and choose or type your answers.",
          "You can change your answers at any time until the time runs out.",
        ]
      : [
          "Put on your headphones and check the volume now.",
          "You will hear each recording ONCE only. The audio starts as soon as you press Start.",
          "Answer all the questions. You can change your answers at any time during the test.",
          "You can move between parts while the audio is playing.",
        ],
    reading: [
      "Answer all the questions.",
      "You can change your answers at any time during the test.",
      "Select text in a passage to highlight it. Click a highlight to remove it.",
      "Use ☆ Review to mark questions you want to check again.",
    ],
    grammar: [
      "Answer all the questions. Choose the correct option or type your answer in the box.",
      "Where you are asked to write a sentence, type the whole sentence.",
      "You can change your answers at any time until the time runs out.",
      "Use ☆ Review to mark questions you want to check again.",
    ],
    vocabulary: [
      "Answer all the questions. Choose the correct option or type your answer in the box.",
      "Check your spelling: answers are marked automatically.",
      "You can change your answers at any time until the time runs out.",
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

  return (
    <main className="exam-scroll grid flex-1 place-items-center overflow-y-auto p-6">
      <div className="w-full max-w-2xl rounded-2xl border border-exam-border bg-exam-panel p-8 shadow-sm">
        <p className="text-sm font-semibold tracking-wide text-exam-subtle uppercase">
          {format === "general" ? "General English" : "IELTS Academic"}
        </p>
        <h1 className="mt-1 text-3xl font-bold">{SECTION_NAME[section]}</h1>
        <div className="mt-4 flex gap-6 text-sm">
          <span>
            <strong className="text-lg">{durationMinutes}</strong> minutes
          </span>
          <span>
            <strong className="text-lg">{questionCount}</strong> {section === "writing" ? "tasks" : "questions"}
          </span>
        </div>
        <h2 className="mt-6 text-sm font-bold tracking-wide uppercase">Instructions to candidates</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed">
          {instructions[section].map((t) => (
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
          The timer starts when you press <strong>Start</strong>. When time runs out, your answers are submitted
          automatically. Stay on this page until you finish: leaving it (another tab or program) is recorded.
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={() => startTransition(() => beginSection(attemptId, section))}
          className="mt-6 w-full rounded-xl bg-exam-accent py-3.5 text-lg font-semibold text-exam-accent-fg transition hover:opacity-90 disabled:opacity-60"
        >
          {pending ? "Starting…" : `Start ${SECTION_NAME[section]}`}
        </button>
      </div>
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Layout pieces                                                        */
/* ------------------------------------------------------------------ */

function SplitPane({ left, right, hidden }: { left: React.ReactNode; right: React.ReactNode; hidden: boolean }) {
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

  return (
    <div ref={box} hidden={hidden} className="h-full">
      <div className="flex h-full">
        <div style={{ width: `${ratio * 100}%` }} className="min-w-0 bg-exam-panel">
          {left}
        </div>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize panels"
          onPointerDown={startDrag}
          className="group relative w-2 shrink-0 cursor-col-resize bg-exam-muted"
        >
          <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-exam-border group-hover:w-1 group-hover:bg-exam-accent" />
          <span className="absolute top-1/2 left-1/2 grid h-10 w-4 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-exam-border bg-exam-panel text-[10px] text-exam-subtle">
            ⋮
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
  return (
    <div id={`task-${n}`} className="flex h-full flex-col p-5">
      <textarea
        data-q={n}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        aria-label={`Answer for writing part ${n}`}
        placeholder="Type your answer here…"
        className="min-h-0 flex-1 resize-none rounded-xl border border-exam-border bg-exam-panel p-5 text-[16px] leading-relaxed focus:outline-2 focus:outline-exam-accent"
      />
      <div className="mt-2 flex justify-between text-sm">
        <span className="text-exam-subtle">
          {maxWords ? `${minWords}–${maxWords} words` : `Minimum ${minWords} words`}
        </span>
        <span className={`font-semibold tabular-nums ${outside ? "text-amber-600" : "text-emerald-600"}`}>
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
              <button type="button" onClick={() => onPart(i)} className="text-sm font-bold whitespace-nowrap">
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
                        aria-label={`Question ${n}${answered ? ", answered" : ""}${flagged.has(n) ? ", marked for review" : ""}`}
                        // 32 px squares, packed 4 px apart: the hit area grows up and down only (44 px), never into a neighbour.
                        className={`relative size-8 rounded-md border text-sm font-semibold tabular-nums transition before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] active:scale-95 motion-reduce:active:scale-100 ${
                          answered
                            ? "border-exam-accent bg-exam-accent text-exam-accent-fg"
                            : "border-exam-border bg-exam-panel hover:border-exam-accent"
                        } ${currentQ === n ? "ring-2 ring-exam-accent ring-offset-1 ring-offset-exam-panel" : ""} ${
                          flagged.has(n) ? "rounded-full" : ""
                        }`}
                      >
                        {n}
                        {flagged.has(n) && (
                          <span className="absolute -top-1 -right-1 size-2.5 rounded-full border border-exam-panel bg-amber-400" />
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
            className="grid size-10 place-items-center rounded-lg border border-exam-border text-lg hover:bg-exam-muted"
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => onStep(1)}
            aria-label="Next question"
            className="grid size-10 place-items-center rounded-lg bg-exam-accent text-lg text-exam-accent-fg hover:opacity-90"
          >
            →
          </button>
        </div>
      )}
    </nav>
  );
}

function ConfirmFinish({
  sectionName,
  unanswered,
  flagged,
  isLast,
  writingWords,
  onCancel,
  onConfirm,
}: {
  sectionName: string;
  unanswered: number;
  flagged: number;
  isLast: boolean;
  writingWords: { n: number; words: number; min: number }[];
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="finish-title"
      className="animate-fade-in fixed inset-0 z-40 grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
    >
      <div className="animate-pop-in w-full max-w-md rounded-2xl border border-exam-border bg-exam-panel p-6 shadow-2xl">
        <h2 id="finish-title" className="text-xl font-bold">
          {isLast ? "Submit your test?" : `Finish the ${sectionName} section?`}
        </h2>
        <ul className="mt-3 space-y-1 text-sm">
          {unanswered > 0 && <li className="text-amber-600">• {unanswered} question(s) not answered</li>}
          {flagged > 0 && <li>• {flagged} question(s) marked for review</li>}
          {writingWords.map((w) => (
            <li key={w.n} className={w.words < w.min ? "text-amber-600" : ""}>
              • Part {w.n}: {w.words} words {w.words < w.min ? `(minimum ${w.min})` : ""}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-exam-subtle">You will not be able to return to this section.</p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-exam-border px-4 py-2 font-medium hover:bg-exam-muted"
          >
            Go back
          </button>
          <button
            type="button"
            onClick={onConfirm}
            autoFocus
            className="rounded-lg bg-exam-accent px-4 py-2 font-semibold text-exam-accent-fg hover:opacity-90"
          >
            {isLast ? "Submit test" : "Finish section"}
          </button>
        </div>
      </div>
    </div>
  );
}
