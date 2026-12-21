"use client";

import { startTransition, useActionState, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { type AskFn, ConfirmContext, useConfirm } from "@/components/ConfirmDialog";
import { Icon } from "@/components/icons";
import { cx, ui } from "@/components/ui";
import { sectionNames } from "@/i18n/sections";
import { SAMPLE_ACADEMIC, SAMPLE_EDUCATION, SAMPLE_GENERAL, SAMPLE_SPEAKING, SAMPLE_TEST } from "@/lib/sample-test";
import { upload as uploadToBlob } from "@vercel/blob/client";
import { extensionOf, IMPORT_TYPES, MAX_IMPORT_BYTES, MEDIA_TYPES, mediaFileName } from "@/lib/media";
import { DEFAULT_RUBRIC, DEFAULT_SECTION_POINTS } from "@/lib/scoring";
import { countQuestions, EXAM_FORMATS, examMinutes, type ExamFormat, type TestContent, testContentSchema } from "@/lib/test-schema";
import type { Messages } from "@/i18n";
import { fmt } from "@/i18n/fmt";
import { AnswerKey } from "./AnswerKey";
import { ContentEditor, describeIssue } from "./ContentEditor";
import { deleteTest, duplicateTest, saveTest, type SaveTestState } from "../actions";

type Initial = {
  id: number;
  title: string;
  subject: string;
  description: string;
  published: boolean;
  showAnswers: boolean;
  content: string;
  rules: Rules;
};

/** Who may take the test and when, as the form fields hold them. */
type Rules = {
  /** "" = no limit. */
  maxAttempts: string;
  /** datetime-local values in the platform's time zone ("" = no limit). */
  opensAt: string;
  closesAt: string;
  accessCode: string;
  /** "101, 102" ("" = every student). */
  groups: string;
  shuffleOptions: boolean;
  shuffleQuestions: boolean;
  requirePhoto: boolean;
  cameraWatch: boolean;
};

/** A new test: one attempt per student, open to everyone, no dates or code; a photo before the start. */
const NEW_RULES: Rules = { maxAttempts: "1", opensAt: "", closesAt: "", accessCode: "", groups: "", shuffleOptions: false, shuffleQuestions: false, requirePhoto: true, cameraWatch: false };

/** A code that is easy to read out in a room (no 0/O or 1/I). */
function randomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

/** A new test has one time for the whole exam; the teacher can give each section its own instead. */
const newTest = ({ format, ...sections }: TestContent) =>
  JSON.stringify({ format, totalMinutes: examMinutes({ format, ...sections }), ...sections }, null, 2);
const SAMPLES: Record<ExamFormat, string> = {
  ielts: newTest(SAMPLE_TEST),
  general: newTest(SAMPLE_GENERAL),
  academic: newTest(SAMPLE_ACADEMIC),
  education: newTest(SAMPLE_EDUCATION),
};

type SectionName = "listening" | "reading" | "grammar" | "vocabulary" | "mcq" | "writing" | "speaking";
const SECTION_ORDER: SectionName[] = ["listening", "reading", "grammar", "vocabulary", "mcq", "writing", "speaking"];

/**
 * Sections the teacher can switch on or off ("taken on the computer"), per exam type.
 * IELTS always has Listening and Reading; a General English test may leave out any section.
 * Academic English has only multiple choice and writing; Education Society also has words to translate.
 */
const OPTIONAL = {
  ielts: ["writing", "speaking"],
  general: ["listening", "reading", "grammar", "vocabulary", "writing"],
  academic: ["mcq", "writing"],
  education: ["vocabulary", "mcq", "writing"],
} as const satisfies Record<ExamFormat, readonly SectionName[]>;
const SECTION_TEMPLATES: Record<ExamFormat, Partial<Record<SectionName, unknown>>> = {
  ielts: { writing: SAMPLE_TEST.writing, speaking: SAMPLE_SPEAKING },
  general: {
    listening: SAMPLE_GENERAL.listening,
    reading: SAMPLE_GENERAL.reading,
    grammar: SAMPLE_GENERAL.grammar,
    vocabulary: SAMPLE_GENERAL.vocabulary,
    writing: SAMPLE_GENERAL.writing,
  },
  academic: { mcq: SAMPLE_ACADEMIC.mcq, writing: SAMPLE_ACADEMIC.writing },
  education: { vocabulary: SAMPLE_EDUCATION.vocabulary, mcq: SAMPLE_EDUCATION.mcq, writing: SAMPLE_EDUCATION.writing },
};
const TEMPLATE_FILE: Record<ExamFormat, string> = {
  ielts: "/templates/ielts-test-template.docx",
  general: "/templates/general-english-template.docx",
  academic: "/templates/academic-english-template.docx",
  education: "/templates/education-society-template.docx",
};

/** A course test's writing is marked out of the sum of its criteria (default 4 × 5 = 20). */
function writingMax(raw: Record<string, unknown>): number {
  const rubric = (raw.writing as { rubric?: { max?: unknown }[] } | undefined)?.rubric ?? DEFAULT_RUBRIC;
  return rubric.reduce((s, c) => s + (typeof c.max === "number" ? c.max : 0), 0);
}

function totalPoints(raw: Record<string, unknown>): number {
  let total = raw.writing ? writingMax(raw) : 0;
  for (const k of ["listening", "reading", "grammar", "vocabulary", "mcq"]) {
    const s = raw[k] as { points?: unknown } | undefined;
    if (s) total += typeof s.points === "number" ? s.points : DEFAULT_SECTION_POINTS;
  }
  return total;
}

/** Interface texts, passed in by the server page in the chosen language. */
export type EditorTexts = {
  editor: Messages["editor"];
  common: Messages["common"];
  answerKey: Messages["answerKey"];
  builder: Messages["builder"];
};

export function TestEditor({
  test,
  texts,
  directUpload = false,
  aiReady = false,
  groupOptions = [],
  subjectOptions = [],
  formats = [...EXAM_FORMATS],
}: {
  test?: Initial;
  texts: EditorTexts;
  /** Student groups that exist, offered as choices. */
  groupOptions?: string[];
  /** Subjects in use (a teacher's own ones, when they have some). */
  subjectOptions?: string[];
  /** Exam types to choose from (a limited teacher gets those of their subjects); a new test starts with the first. */
  formats?: ExamFormat[];
  /** Running on Vercel: media go straight to Blob storage and imports are limited to 4.5 MB. */
  directUpload?: boolean;
  /** The server has a key for AI marking. */
  aiReady?: boolean;
}) {
  const { editor: t, common } = texts;
  const [state, action, pending] = useActionState<SaveTestState, FormData>(saveTest, {});
  // Controlled fields: React resets uncontrolled form fields after an action completes.
  const [title, setTitle] = useState(test?.title ?? "");
  const [subject, setSubject] = useState(test?.subject ?? (subjectOptions.length === 1 ? subjectOptions[0] : ""));
  const [description, setDescription] = useState(test?.description ?? "");
  const [published, setPublished] = useState(test?.published ?? false);
  const [showAnswers, setShowAnswers] = useState(test?.showAnswers ?? true);
  const [content, setContent] = useState(test?.content ?? SAMPLES[formats[0]]);
  // The content as edited (even if it does not validate yet), to see its type and which sections it has.
  const raw = useMemo(() => {
    try {
      const j: unknown = JSON.parse(content);
      return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }, [content]);
  // IELTS (bands) or a course test (points). Stored in the test content.
  const format = EXAM_FORMATS.find((f) => f === raw?.format) ?? "ielts";
  const LABEL = useMemo(() => sectionNames(common, format), [common, format]);
  const [rules, setRules] = useState<Rules>(test?.rules ?? NEW_RULES);
  const setRule = <K extends keyof Rules>(key: K, value: Rules[K]) => setRules((r) => ({ ...r, [key]: value }));
  const [deleting, startDelete] = useTransition();
  const [copying, startCopy] = useTransition();
  const [confirmUI, ask] = useConfirm();
  const router = useRouter();
  // Nested editors (parts, groups, tasks) ask through the same dialog, with Cancel in the page's language.
  const askNested = useCallback<AskFn>((a) => ask({ ...a, cancelLabel: a.cancelLabel ?? common.cancel }), [ask, common.cancel]);

  /* ---------- unsaved changes ---------- */
  // Everything the Save button sends, as one string: different from the last save = unsaved work.
  const snapshot = JSON.stringify([title, subject, description, published, showAnswers, content, rules]);
  const [baseline, setBaseline] = useState(snapshot);
  const submitted = useRef<string | null>(null);
  // Set while the page is about to change on purpose (create, duplicate, delete), so the guard stays quiet.
  const leaving = useRef(false);
  const dirty = snapshot !== baseline;
  useEffect(() => {
    if (state.ok && submitted.current) {
      setBaseline(submitted.current);
      submitted.current = null;
    }
    if (state.ok === false) leaving.current = false;
  }, [state]);

  // Closing the tab or reloading asks the browser's own question; links inside the app ask ours.
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  });
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current && !leaving.current) e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || leaving.current || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.hash)) return;
      e.preventDefault();
      e.stopPropagation();
      void ask({ message: t.leaveConfirm, confirmLabel: t.leaveAnyway, cancelLabel: t.keepEditing, danger: true }).then((ok) => {
        if (ok) {
          leaving.current = true;
          router.push(url.pathname + url.search + url.hash);
        }
      });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [ask, router, t]);

  // Live validation as the teacher types.
  const check = useMemo(() => {
    let json: unknown;
    try {
      json = JSON.parse(content);
    } catch (e) {
      return { ok: false as const, errors: [fmt(t.invalidJson, { error: (e as Error).message })] };
    }
    const r = testContentSchema.safeParse(json);
    if (!r.success) {
      // Missing correct answers are the usual problem after importing a paper test: say it plainly.
      const isAnswer = (i: { path: PropertyKey[] }) => i.path[i.path.length - 1] === "answer";
      const noAnswer = new Set(r.error.issues.filter(isAnswer).map((i) => i.path.slice(0, -1).join("."))).size;
      const other = r.error.issues.filter((i) => !isAnswer(i));
      return {
        ok: false as const,
        errors: [
          ...(noAnswer ? [fmt(t.needAnswers, { n: noAnswer })] : []),
          ...other.slice(0, 8).map((i) => describeIssue(i, json, LABEL, texts.builder)),
        ],
      };
    }
    return { ok: true as const, counts: countQuestions(r.data), data: r.data };
  }, [content, t, LABEL, texts.builder]);

  /** Upload an audio or image file for the test; returns the URL students load it from. */
  async function uploadMedia(file: File): Promise<string> {
    if (directUpload) {
      // Straight from the browser to Blob storage (no 4.5 MB request limit); served by /api/media/<name>.
      const ext = extensionOf(file.name);
      if (!MEDIA_TYPES[ext]) throw new Error(`.${ext || "?"}: ${t.mediaTypes}`);
      const hex = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
      const name = mediaFileName(file.name, hex);
      await uploadToBlob(`media/${name}`, file, {
        access: "public",
        handleUploadUrl: "/api/upload/blob",
        contentType: MEDIA_TYPES[ext],
        multipart: file.size > 8 * 1024 * 1024,
      });
      return `/api/media/${name}`;
    }
    const body = new FormData();
    body.append("file", file);
    const res = await fetch("/api/upload", { method: "POST", body });
    const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !data.url) throw new Error(data.error ?? t.uploadFailed);
    return data.url;
  }

  // Classroom listening: the teacher plays the recording through the room speakers.
  const listening = raw?.listening && typeof raw.listening === "object" ? (raw.listening as Record<string, unknown>) : undefined;
  const classroomMode = Boolean(listening?.classroomMode);
  const listeningAudio = listening
    ? [listening.audioUrl, ...(Array.isArray(listening.parts) ? listening.parts : []).map((p) => (p as { audioUrl?: unknown })?.audioUrl)].filter(
        (u): u is string => typeof u === "string" && u.length > 0,
      )
    : [];

  /** A course test: points and writing criteria instead of bands. */
  const course = format !== "ielts";

  // A section switched off is kept here, so switching it back on restores the teacher's text.
  const removed = useRef<Partial<Record<SectionName, unknown>>>({});

  /** Tick = the section is part of the computer exam; untick = it is left out of the test. */
  function toggleSection(key: SectionName, on: boolean) {
    if (!raw) return;
    const json = { ...raw };
    if (on) {
      json[key] = removed.current[key] ?? SECTION_TEMPLATES[format][key];
    } else {
      removed.current[key] = json[key];
      delete json[key];
    }
    // Keep sections in exam order so the JSON stays easy to read.
    const ordered: Record<string, unknown> = { format: json.format ?? format };
    for (const k of SECTION_ORDER) if (json[k] !== undefined) ordered[k] = json[k];
    for (const [k, v] of Object.entries(json)) if (!(k in ordered)) ordered[k] = v;
    setContent(JSON.stringify(ordered, null, 2));
  }

  const wholeExam = raw?.totalMinutes !== undefined;
  /** The sections' own times together. */
  const sectionMinutes = (json: Record<string, unknown>) =>
    SECTION_ORDER.reduce((s, k) => {
      const m = (json[k] as { durationMinutes?: unknown } | undefined)?.durationMinutes;
      return s + (typeof m === "number" ? m : 0);
    }, 0);

  /** One time for the whole exam (in minutes), or null: each section has its own. */
  function setTotalMinutes(n: number | null) {
    if (!raw) return;
    const { format: f, totalMinutes: _old, ...rest } = raw;
    void _old;
    setContent(JSON.stringify({ format: f ?? format, ...(n == null ? {} : { totalMinutes: Number.isFinite(n) ? Math.round(n) : 0 }), ...rest }, null, 2));
  }

  /** Change one number of a section (time in minutes, or points). */
  function setSectionValue(key: string, field: "durationMinutes" | "points", n: number) {
    if (!raw || typeof raw[key] !== "object") return;
    const value = Number.isFinite(n) ? Math.round(n) : 0;
    setContent(JSON.stringify({ ...raw, [key]: { ...(raw[key] as object), [field]: value } }, null, 2));
  }

  /** IELTS ⇄ General English: the questions are replaced by a sample of the chosen type. */
  async function chooseFormat(next: ExamFormat) {
    if (next === format) return;
    const untouched = Object.values(SAMPLES).includes(content);
    if (
      !untouched &&
      !(await ask({
        message: fmt(t.switchConfirm, { type: common[next] }),
        confirmLabel: t.switchType,
        cancelLabel: common.cancel,
        danger: true,
      }))
    ) {
      return;
    }
    removed.current = {};
    setImportInfo(null);
    setContent(SAMPLES[next]);
  }

  /* ---------- import from Word / PDF ---------- */
  const [importing, setImporting] = useState(false);
  const [importInfo, setImportInfo] = useState<{
    name: string;
    warnings: string[];
    notes: string[];
    error?: string;
  } | null>(null);

  async function importFile(file: File) {
    if (file.size > MAX_IMPORT_BYTES) {
      setImportInfo({ name: file.name, warnings: [], notes: [], error: t.tooLargeImport });
      return;
    }
    if (
      test &&
      !(await ask({
        message: fmt(t.replaceConfirm, { file: file.name }),
        confirmLabel: t.replaceQuestions,
        cancelLabel: common.cancel,
        danger: true,
      }))
    )
      return;
    setImporting(true);
    try {
      const body = new FormData();
      if (directUpload) {
        // Vercel accepts at most 4.5 MB per request, so the file goes straight to Blob storage
        // first and the importer gets only its name (it deletes the copy once read).
        const ext = extensionOf(file.name);
        if (!IMPORT_TYPES[ext]) throw new Error(t.importFailed);
        const hex = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
        const name = mediaFileName(file.name, hex);
        await uploadToBlob(`imports/${name}`, file, {
          access: "public",
          handleUploadUrl: "/api/upload/blob",
          contentType: IMPORT_TYPES[ext],
          multipart: file.size > 8 * 1024 * 1024,
        });
        body.append("blob", name);
        body.append("name", file.name);
      } else {
        body.append("file", file);
      }
      // IELTS template or a General English (university) test: read the document accordingly.
      body.append("format", format);
      const res = await fetch("/api/import", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as {
        content?: unknown;
        warnings?: string[];
        notes?: string[];
        title?: string;
        error?: string;
      };
      if (!res.ok || !data.content) throw new Error(data.error ?? t.importFailed);
      // The document says how long each part is; the test keeps its kind of clock (the paper's own total comes first).
      const read = data.content as Record<string, unknown>;
      const { format: f, totalMinutes, ...sections } = read;
      setContent(JSON.stringify({ format: f, ...(wholeExam ? { totalMinutes: totalMinutes ?? sectionMinutes(sections) } : {}), ...sections }, null, 2));
      removed.current = {};
      // Name the test after the document's first line, or else the file name.
      if (!title.trim()) setTitle(data.title ?? file.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s*\(\d+\)$/, ""));
      setImportInfo({ name: file.name, warnings: data.warnings ?? [], notes: data.notes ?? [] });
    } catch (e) {
      setImportInfo({ name: file.name, warnings: [], notes: [], error: (e as Error).message });
    } finally {
      setImporting(false);
    }
  }

  /** General English: AI marks the writing after the test is submitted. */
  function setAiGrading(on: boolean) {
    if (!raw?.writing || typeof raw.writing !== "object") return;
    setContent(JSON.stringify({ ...raw, writing: { ...raw.writing, aiGrading: on } }, null, 2));
  }

  function setClassroomMode(on: boolean) {
    try {
      const json = JSON.parse(content) as { listening?: Record<string, unknown> };
      if (!json.listening) return;
      json.listening.classroomMode = on;
      setContent(JSON.stringify(json, null, 2));
    } catch {}
  }

  return (
    <ConfirmContext value={askNested}>
    <div className="mx-auto max-w-5xl">
      <form
        onSubmit={(e) => {
        // Dispatch manually: a plain form action makes React reset the form afterwards,
        // which visually clears controlled <select> fields.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        submitted.current = snapshot;
        // A new test moves to its own page once created.
        if (!test) leaving.current = true;
        startTransition(() => action(data));
      }}
      className={"space-y-6"}
      >
        {test && <input type="hidden" name="id" value={test.id} />}
        <section className={cx(ui.card, "space-y-5 p-6")}>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-slate-900">{t.examType}</legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label={t.examType}>
              {(
                [
                  ["ielts", common.ielts, t.ieltsHelp],
                  ["general", common.general, t.generalHelp],
                  ["academic", common.academic, t.academicHelp],
                  ["education", common.education, t.educationHelp],
                ] as [ExamFormat, string, string][]
              ).filter(([value]) => formats.includes(value) || value === format).map(([value, label, help]) => (
                <label
                  key={value}
                  className={cx(
                    "flex cursor-pointer items-start gap-3 rounded-xl p-4 text-sm ring-1 transition",
                    format === value ? "bg-indigo-50 ring-2 ring-indigo-500" : "bg-white ring-slate-200 hover:ring-slate-300",
                    !raw && "pointer-events-none opacity-50",
                  )}
                >
                  <input
                    type="radio"
                    name="examType"
                    value={value}
                    checked={format === value}
                    onChange={() => void chooseFormat(value)}
                    className="mt-0.5 size-4 accent-indigo-600"
                  />
                  <span>
                    <span className="block font-semibold text-slate-900">{label}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{help}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="title" className={ui.label}>
              {t.title}
            </label>
            <input id="title" name="title" required value={title} onChange={(e) => setTitle(e.target.value)} className={ui.input} placeholder={t.titlePlaceholder} />
          </div>
          <div>
            <label htmlFor="subject" className={ui.label}>
              {t.subject}
            </label>
            <input id="subject" name="subject" list="subject-list" maxLength={60} value={subject} onChange={(e) => setSubject(e.target.value)} className={ui.input} placeholder={t.subjectPlaceholder} aria-describedby="subject-help" />
            <datalist id="subject-list">
              {subjectOptions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <p id="subject-help" className="mt-1 text-xs text-slate-600">{t.subjectHelp}</p>
          </div>
          <div>
            <label htmlFor="description" className={ui.label}>
              {t.description} <span className="font-normal text-slate-500">{common.optional}</span>
            </label>
            <input id="description" name="description" value={description} onChange={(e) => setDescription(e.target.value)} className={ui.input} />
          </div>
          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" name="published" checked={published} onChange={(e) => setPublished(e.target.checked)} className="size-4 accent-indigo-600" />
              {t.published}
              {test && published !== test.published && <span className="text-xs text-amber-800">({t.publishOnSave})</span>}
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" name="showAnswers" checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} className="size-4 accent-indigo-600" />
              {t.showAnswers}
            </label>
          </div>
          {listening && (
            <label className="flex items-start gap-2 rounded-lg bg-indigo-50/60 p-3 text-sm text-slate-700 ring-1 ring-indigo-100">
              <input
                type="checkbox"
                checked={classroomMode}
                onChange={(e) => setClassroomMode(e.target.checked)}
                className="mt-0.5 size-4 accent-indigo-600"
              />
              <span>
                <span className="font-medium text-slate-900">{t.classroom}</span>
                <span className="block text-xs text-slate-500">{t.classroomHelp}</span>
              </span>
            </label>
          )}

          {course && raw?.writing && typeof raw.writing === "object" ? (
            <label className="flex items-start gap-2 rounded-lg bg-indigo-50/60 p-3 text-sm text-slate-700 ring-1 ring-indigo-100">
              <input
                type="checkbox"
                checked={Boolean((raw.writing as { aiGrading?: unknown }).aiGrading)}
                onChange={(e) => setAiGrading(e.target.checked)}
                className="mt-0.5 size-4 accent-indigo-600"
              />
              <span>
                <span className="font-medium text-slate-900">{t.aiGrading}</span>
                <span className="block text-xs text-slate-600">{t.aiGradingHelp}</span>
                {!aiReady && <span className="mt-1 block text-xs font-medium text-amber-800">{t.aiGradingNoKey}</span>}
              </span>
            </label>
          ) : null}

          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-slate-900">{t.onComputer}</legend>
            {course && (
              <p className="mb-2 text-xs text-slate-500">{t.onComputerHelp}</p>
            )}
            <div className={cx("grid gap-3 sm:grid-cols-2", OPTIONAL[format].length > 2 && "lg:grid-cols-3")}>
              {OPTIONAL[format].map((key) => {
                const help = (t.optional[format] as Partial<Record<SectionName, string>>)[key];
                const label = fmt(t.sectionOnComputer, { section: LABEL[key] });
                return (
                <label
                  key={key}
                  className={cx(
                    "flex items-start gap-2 rounded-lg p-3 text-sm ring-1",
                    raw?.[key] ? "bg-indigo-50/60 ring-indigo-200" : "bg-slate-50 ring-slate-200",
                    !raw && "opacity-50",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(raw?.[key])}
                    disabled={!raw}
                    onChange={(e) => toggleSection(key, e.target.checked)}
                    className="mt-0.5 size-4 accent-indigo-600"
                  />
                  <span>
                    <span className="font-medium text-slate-900">{label}</span>
                    <span className="block text-xs text-slate-500">{help}</span>
                  </span>
                </label>
                );
              })}
            </div>
            {!raw && <p className="mt-2 text-xs text-red-600">{t.jsonError}</p>}
          </fieldset>

          {raw && SECTION_ORDER.some((k) => raw[k]) && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-900">
                {t.time} <span className="font-normal text-slate-500">{t.minutes}</span>
              </legend>
              <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-700">
                {([true, false] as const).map((whole) => (
                  <label key={String(whole)} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="clock"
                      checked={wholeExam === whole}
                      onChange={() => setTotalMinutes(whole ? sectionMinutes(raw) : null)}
                      className="size-4 accent-indigo-600"
                    />
                    {whole ? t.timeWhole : t.timeSections}
                  </label>
                ))}
              </div>
              {wholeExam && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="w-24">
                    <input
                      type="number"
                      min={1}
                      max={600}
                      value={typeof raw.totalMinutes === "number" && raw.totalMinutes > 0 ? raw.totalMinutes : ""}
                      onChange={(e) => setTotalMinutes(e.target.valueAsNumber)}
                      aria-label={t.timeWhole}
                      className={ui.input}
                    />
                  </span>
                  <p className="text-sm text-slate-600">{t.timeWholeHelp}</p>
                </div>
              )}
              {!wholeExam && <div className="flex flex-wrap items-end gap-3">
                {SECTION_ORDER.filter((k) => raw[k] && typeof raw[k] === "object").map((k) => {
                  const minutes = (raw[k] as { durationMinutes?: unknown }).durationMinutes;
                  return (
                    <label key={k} className="text-sm text-slate-600">
                      <span className="mb-1 block font-medium">{LABEL[k]}</span>
                      <input
                        type="number"
                        min={1}
                        max={180}
                        value={typeof minutes === "number" ? minutes : ""}
                        onChange={(e) => setSectionValue(k, "durationMinutes", e.target.valueAsNumber)}
                        aria-label={fmt(t.timeAria, { section: LABEL[k] })}
                        className={cx(ui.input, "w-24")}
                      />
                    </label>
                  );
                })}
                <p className="pb-2.5 text-sm text-slate-500">
                  {t.total}{" "}
                  <strong className="text-slate-900">
                    {sectionMinutes(raw)} {t.min}
                  </strong>
                </p>
              </div>}
            </fieldset>
          )}

          {raw && course && SECTION_ORDER.some((k) => raw[k]) && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-900">
                {t.points} <span className="font-normal text-slate-500">{t.pointsHint}</span>
              </legend>
              <div className="flex flex-wrap items-end gap-3">
                {(["listening", "reading", "grammar", "vocabulary", "mcq"] as const)
                  .filter((k) => raw[k] && typeof raw[k] === "object")
                  .map((k) => {
                    const pts = (raw[k] as { points?: unknown }).points;
                    return (
                      <label key={k} className="text-sm text-slate-600">
                        <span className="mb-1 block font-medium">{LABEL[k]}</span>
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          value={typeof pts === "number" ? pts : DEFAULT_SECTION_POINTS}
                          onChange={(e) => setSectionValue(k, "points", e.target.valueAsNumber)}
                          aria-label={fmt(t.pointsAria, { section: LABEL[k] })}
                          className={cx(ui.input, "w-24")}
                        />
                      </label>
                    );
                  })}
                {Boolean(raw.writing) && (
                  <div className="text-sm text-slate-600">
                    <span className="mb-1 block font-medium">{LABEL.writing}</span>
                    <span className="flex h-[42px] items-center rounded-lg bg-slate-50 px-3 text-slate-700 ring-1 ring-slate-200">
                      {writingMax(raw)} <span className="ml-1 text-xs text-slate-500">{t.byCriteria}</span>
                    </span>
                  </div>
                )}
                <p className="pb-2.5 text-sm text-slate-500">
                  {t.total} <strong className="text-slate-900">{fmt(t.pointsTotal, { n: totalPoints(raw) })}</strong>
                </p>
              </div>
            </fieldset>
          )}
        </section>

        {/* Who may take the test, when, and how often. */}
        <section className={cx(ui.card, "space-y-5 p-6")} aria-labelledby="rules-title">
          <div>
            <h2 id="rules-title" className="text-sm font-semibold text-slate-900">
              {t.rulesTitle}
            </h2>
            <p className="mt-1 text-sm text-slate-500">{t.rulesHelp}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="maxAttempts" className={ui.label}>
                {t.maxAttempts}
              </label>
              <input
                id="maxAttempts"
                name="maxAttempts"
                type="number"
                min={1}
                max={100}
                value={rules.maxAttempts}
                onChange={(e) => setRule("maxAttempts", e.target.value)}
                placeholder={t.unlimited}
                className={ui.input}
              />
              <p className="mt-1 text-xs text-slate-500">{t.maxAttemptsHelp}</p>
            </div>
            <div>
              <label htmlFor="opensAt" className={ui.label}>
                {t.opensAt}
              </label>
              <input
                id="opensAt"
                name="opensAt"
                type="datetime-local"
                value={rules.opensAt}
                onChange={(e) => setRule("opensAt", e.target.value)}
                className={ui.input}
              />
            </div>
            <div>
              <label htmlFor="closesAt" className={ui.label}>
                {t.closesAt}
              </label>
              <input
                id="closesAt"
                name="closesAt"
                type="datetime-local"
                value={rules.closesAt}
                onChange={(e) => setRule("closesAt", e.target.value)}
                className={ui.input}
              />
            </div>
          </div>
          <p className="-mt-2 text-xs text-slate-500">
            {t.windowHelp}{" "}
            {rules.opensAt || rules.closesAt ? (
              <span className="font-medium text-slate-700">
                {[rules.opensAt && `${t.opensAt}: ${readableDate(rules.opensAt)}`, rules.closesAt && `${t.closesAt}: ${readableDate(rules.closesAt)}`]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            ) : null}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="accessCode" className={ui.label}>
                {t.accessCode} <span className="font-normal text-slate-500">{common.optional}</span>
              </label>
              <div className="flex gap-2">
                <input
                  id="accessCode"
                  name="accessCode"
                  maxLength={40}
                  autoComplete="off"
                  value={rules.accessCode}
                  onChange={(e) => setRule("accessCode", e.target.value.toUpperCase())}
                  className={cx(ui.input, "font-mono tracking-widest")}
                />
                <button type="button" onClick={() => setRule("accessCode", randomCode())} className={cx(ui.btn, ui.btnSecondary, "shrink-0")}>
                  {t.generateCode}
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500">{t.accessCodeHelp}</p>
            </div>
            <div>
              <label htmlFor="groups" className={ui.label}>
                {t.groups} <span className="font-normal text-slate-500">{common.optional}</span>
              </label>
              <input
                id="groups"
                name="groups"
                value={rules.groups}
                onChange={(e) => setRule("groups", e.target.value)}
                placeholder={t.groupsPlaceholder}
                className={ui.input}
              />
              {groupOptions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {groupOptions.map((g) => {
                    const chosen = rules.groups.split(/[,;]/).map((x) => x.trim().toLowerCase()).includes(g.toLowerCase());
                    return (
                      <button
                        key={g}
                        type="button"
                        aria-pressed={chosen}
                        onClick={() => {
                          const list = rules.groups.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
                          const next = chosen ? list.filter((x) => x.toLowerCase() !== g.toLowerCase()) : [...list, g];
                          setRule("groups", next.join(", "));
                        }}
                        className={cx(
                          "rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition",
                          chosen ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
                        )}
                      >
                        {g}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="mt-1 text-xs text-slate-500">{t.groupsHelp}</p>
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="shuffleOptions"
              checked={rules.shuffleOptions}
              onChange={(e) => setRule("shuffleOptions", e.target.checked)}
              className="mt-0.5 size-4 accent-indigo-600"
            />
            <span>
              <span className="font-medium text-slate-900">{t.shuffleOptions}</span>
              <span className="block text-xs text-slate-500">{t.shuffleOptionsHelp}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="shuffleQuestions"
              checked={rules.shuffleQuestions}
              onChange={(e) => setRule("shuffleQuestions", e.target.checked)}
              className="mt-0.5 size-4 accent-indigo-600"
            />
            <span>
              <span className="font-medium text-slate-900">{t.shuffleQuestions}</span>
              <span className="block text-xs text-slate-500">{t.shuffleQuestionsHelp}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="requirePhoto"
              checked={rules.requirePhoto}
              onChange={(e) => setRule("requirePhoto", e.target.checked)}
              className="mt-0.5 size-4 accent-indigo-600"
            />
            <span>
              <span className="font-medium text-slate-900">{t.requirePhoto}</span>
              <span className="block text-xs text-slate-500">{t.requirePhotoHelp}</span>
            </span>
          </label>
          {rules.requirePhoto && (
            <label className="ml-6 flex items-start gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                name="cameraWatch"
                checked={rules.cameraWatch}
                onChange={(e) => setRule("cameraWatch", e.target.checked)}
                className="mt-0.5 size-4 accent-indigo-600"
              />
              <span>
                <span className="font-medium text-slate-900">{t.cameraWatch}</span>
                <span className="block text-xs text-slate-500">{t.cameraWatchHelp}</span>
              </span>
            </label>
          )}
        </section>

        <section className={cx(ui.card, "overflow-hidden")}>
          <div className="p-6">
            <h2 className="text-sm font-semibold text-slate-900">{t.importTitle}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {{ ielts: t.importIelts, general: t.importGeneral, academic: t.importAcademic, education: t.importEducation }[format]}{" "}
              <a href={TEMPLATE_FILE[format]} download className="font-semibold text-indigo-600 hover:text-indigo-500">
                {fmt(t.downloadTemplate, { type: common[format] })}
              </a>
            </p>
            <label
              className={cx(
                "mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500 transition hover:border-indigo-300 hover:bg-indigo-50/40",
                importing && "pointer-events-none opacity-60",
              )}
            >
              <span className="font-medium text-slate-700">{importing ? t.reading : t.choose}</span>
              <span className="mt-0.5 text-xs">
                {importing ? t.scanSlow : t.chooseHint}
              </span>
              <input
                type="file"
                accept=".docx,.doc,.pdf,.txt"
                aria-label={t.importAria}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importFile(f);
                  e.target.value = "";
                }}
              />
            </label>
            {importInfo && (
              <div
                role="status"
                className={cx(
                  "mt-3 rounded-lg px-4 py-3 text-sm ring-1",
                  importInfo.error
                    ? "bg-red-50 text-red-700 ring-red-200"
                    : importInfo.warnings.length
                      ? "bg-amber-50 text-amber-800 ring-amber-200"
                      : "bg-emerald-50 text-emerald-800 ring-emerald-200",
                )}
              >
                {importInfo.error ? (
                  <p>
                    <strong>{importInfo.name}:</strong> {importInfo.error}
                  </p>
                ) : (
                  <>
                    <p className="font-semibold">
                      {fmt(t.imported, { file: importInfo.name })}
                      {importInfo.warnings.length > 0 && fmt(t.toFix, { n: importInfo.warnings.length })}
                    </p>
                    {importInfo.warnings.length > 0 && (
                      <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">
                        {importInfo.warnings.map((w, i) => (
                          <li key={i}>• {w}</li>
                        ))}
                      </ul>
                    )}
                    {importInfo.notes.map((n) => (
                      <p key={n} className="mt-2 font-medium">
                        {t.next} {n}
                      </p>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>

          {raw && (
            <AnswerKey
              raw={raw}
              onChange={(json) => setContent(JSON.stringify(json, null, 2))}
              t={texts.answerKey}
              sections={LABEL}
            />
          )}

        </section>

        {/* The test content travels with the form; it is edited visually below. */}
        <input type="hidden" name="content" value={content} />
        {raw && (
          <ContentEditor
            raw={raw}
            onChange={(json) => setContent(JSON.stringify(json, null, 2))}
            format={format}
            t={texts.builder}
            labels={LABEL}
            upload={uploadMedia}
            classroomAudio={classroomMode && listeningAudio.length > 0 ? <ClassroomAudio urls={listeningAudio} t={t} /> : undefined}
          />
        )}

        <section className={cx(ui.card, "overflow-hidden")}>
          <div
            className={cx(
              "px-5 py-3 text-sm",
              check.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700",
            )}
            aria-live="polite"
          >
            {check.ok ? (
              <p>
                {t.valid}{" "}
                {[
                  check.counts.listening && fmt(t.countListening, { n: check.counts.listening }),
                  check.counts.reading && fmt(t.countReading, { n: check.counts.reading }),
                  check.counts.grammar && fmt(t.countGrammar, { n: check.counts.grammar }),
                  check.counts.vocabulary && fmt(t.countVocabulary, { n: check.counts.vocabulary }),
                  check.counts.mcq && fmt(t.countMcq, { n: check.counts.mcq }),
                  check.counts.writing && fmt(t.countWriting, { n: check.counts.writing }),
                  course && raw && fmt(t.pointsTotal, { n: totalPoints(raw) }),
                  check.counts.speaking && fmt(t.countSpeaking, { n: check.counts.speaking }),
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            ) : (
              <ul className="space-y-0.5">
                {check.errors.map((e) => (
                  <li key={e}>• {e}</li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {state.errors && state.errors.length > 0 && (
          <div role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
            <p className="font-semibold">{t.couldNotSave}</p>
            <ul className="mt-1 space-y-0.5">
              {state.errors.map((e) => (
                <li key={e}>• {e}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Sticky: Save, its state and whether the test is valid stay in view on a 5,000 px form. */}
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-8px_24px_-16px_rgb(15_23_42/0.25)] backdrop-blur sm:mx-0 sm:rounded-t-2xl sm:border-x">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <button type="submit" disabled={pending || !check.ok} className={cx(ui.btn, ui.btnPrimary)}>
                {pending ? common.saving : test ? t.saveChanges : t.createTest}
              </button>
              <p aria-live="polite" className="flex min-w-0 items-center gap-1.5 text-sm">
                {!check.ok ? (
                  <span className="flex items-center gap-1.5 font-medium text-red-700">
                    <Icon name="alert" className="size-4" />
                    {t.invalidShort}
                  </span>
                ) : pending ? null : dirty || !test ? (
                  <span className="flex items-center gap-1.5 font-medium text-amber-800">
                    <span aria-hidden className="size-2 rounded-full bg-amber-500" />
                    {t.unsaved}
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 text-emerald-700">
                    <Icon name="check" className="size-4" />
                    {state.ok ? common.saved : t.allSaved}
                  </span>
                )}
              </p>
            </div>
            {test && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={copying}
                  onClick={() => {
                    leaving.current = true;
                    startCopy(() => duplicateTest(test.id));
                  }}
                  className={cx(ui.btn, ui.btnSecondary)}
                  title={t.duplicateHelp}
                >
                  {copying ? common.saving : t.duplicate}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={async () => {
                    if (await ask({ message: t.deleteConfirm, confirmLabel: t.deleteTest, cancelLabel: common.cancel, danger: true })) {
                      leaving.current = true;
                      startDelete(() => deleteTest(test.id));
                    }
                  }}
                  className={cx(ui.btn, ui.btnDanger)}
                >
                  {t.deleteTest}
                </button>
              </div>
            )}
          </div>
        </div>
      </form>
      {confirmUI}
    </div>
    </ConfirmContext>
  );
}

/** "2026-12-15T09:00" → "15 Dec 2026, 09:00" (the browser's own picker may show mm/dd/yyyy). */
function readableDate(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) return local;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  return `${Number(m[3])} ${month} ${m[1]}, ${m[4]}:${m[5]}`;
}

/** Player for the teacher's computer, connected to the classroom speakers. */
function ClassroomAudio({ urls, t }: { urls: string[]; t: Messages["editor"] }) {
  return (
    <section className={cx(ui.card, "p-5")}>
      <h2 className="text-sm font-semibold text-slate-900">{t.classroomAudio}</h2>
      <p className="mt-1 text-xs text-slate-500">{t.classroomAudioHelp}</p>
      <ol className="mt-3 space-y-3">
        {urls.map((url, i) => (
          <li key={`${url}-${i}`}>
            {urls.length > 1 && <p className="mb-1 text-xs font-medium text-slate-600">{fmt(t.recording, { n: i + 1 })}</p>}
            <audio controls preload="metadata" src={url} className="w-full" />
          </li>
        ))}
      </ol>
    </section>
  );
}
