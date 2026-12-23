"use client";

import { useAsk } from "@/components/ConfirmDialog";
import { createContext, useContext, useState } from "react";
import { cx, ui } from "@/components/ui";
import type { Messages } from "@/i18n";
import { fmt } from "@/i18n/fmt";
import { DEFAULT_RUBRIC } from "@/lib/scoring";
import { binaryChoices, type ExamFormat } from "@/lib/test-schema";

/**
 * Visual editor for a test's content: every text, question, option, answer, audio and image
 * that students see, section by section. It edits the same JSON document the import produces,
 * so the teacher never has to touch JSON. Invalid states (an empty question, a missing answer)
 * are allowed while typing; the check under the editor lists what is left to fix.
 */

type Json = Record<string, unknown>;
type Path = (string | number)[];
type T = Messages["builder"];
type SectionKey = "listening" | "reading" | "grammar" | "vocabulary" | "mcq" | "writing" | "speaking";
type GroupType = "mcq" | "tfng" | "ynng" | "gap" | "matching";

const SECTION_ORDER: SectionKey[] = ["listening", "reading", "grammar", "vocabulary", "mcq", "writing", "speaking"];
const GROUP_TYPES: GroupType[] = ["mcq", "tfng", "ynng", "gap", "matching"];
/** Academic English has only multiple-choice questions. */
const typesFor = (section: SectionKey): GroupType[] => (section === "mcq" ? ["mcq"] : GROUP_TYPES);
/** A course test's True/False and Yes/No questions have no NOT GIVEN, so their names drop it too. */
const typeLabel = (t: T, x: GroupType, format: ExamFormat) =>
  format !== "ielts" && x === "tfng" ? t.types.tf : format !== "ielts" && x === "ynng" ? t.types.yn : t.types[x];
/** Most parts / texts / tasks a section may have (as in the schema). */
const LIMITS = { listening: 4, reading: 3, grammar: 10, vocabulary: 10, mcq: 10, writing: 2, speaking: 3 };
/** The shared input style without its full width, so fields can sit side by side (each sets its own width). */
const INPUT = ui.input.replace("block w-full ", "");

/* ---------- small JSON helpers ---------- */

const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const letter = (i: number) => String.fromCharCode(65 + i);

function getIn(root: unknown, path: Path): unknown {
  let cur: unknown = root;
  for (const k of path) cur = cur && typeof cur === "object" ? (cur as Record<string | number, unknown>)[k] : undefined;
  return cur;
}

/** A copy of the document with one value replaced. `undefined` removes an object key. */
function setIn(root: Json, path: Path, value: unknown): Json {
  const copy = structuredClone(root);
  let cur = copy as Record<string | number, unknown>;
  path.slice(0, -1).forEach((k, i) => {
    if (!cur[k] || typeof cur[k] !== "object") cur[k] = typeof path[i + 1] === "number" ? [] : {};
    cur = cur[k] as Record<string | number, unknown>;
  });
  const last = path[path.length - 1];
  if (value === undefined && !Array.isArray(cur)) delete cur[last];
  else cur[last] = value;
  return copy;
}

/** Every question number used in a section (to number a new question). */
function numbersIn(v: unknown): number[] {
  if (Array.isArray(v)) return v.flatMap(numbersIn);
  if (!v || typeof v !== "object") return [];
  return Object.entries(v as Json).flatMap(([k, x]) =>
    k === "questions" ? list(x).map((q) => Number(q.n)).filter(Number.isFinite) : numbersIn(x),
  );
}

/** A new question of the given type. */
function newQuestion(type: string, n: number): Json {
  if (type === "mcq") return { n, prompt: "", options: ["", "", ""], answer: "" };
  return { n, prompt: "", answer: "" };
}

/** A group of another type, keeping the question numbers and texts (answers are reset). */
function convertGroup(g: Json, type: GroupType): Json {
  const out: Json = {
    type,
    instructions: str(g.instructions),
    questions: list(g.questions).map((q) => {
      const next = newQuestion(type, Number(q.n));
      next.prompt = str(q.prompt);
      if (type === "mcq" && Array.isArray(q.options) && q.options.length >= 2) next.options = q.options;
      return next;
    }),
  };
  if (type === "gap" && g.title) out.title = g.title;
  if (type === "matching") {
    out.optionsTitle = str(g.optionsTitle);
    out.options = list(g.options).length >= 2 ? g.options : [{ key: "A", text: "" }, { key: "B", text: "" }];
  }
  return out;
}

/** The key for a new matching option: continues i, ii, iii… / 1, 2, 3… / A, B, C… */
function nextKey(keys: string[]): string {
  const n = keys.length + 1;
  if (keys.length && keys.every((k) => /^[ivx]+$/.test(k))) {
    const roman = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv"];
    return roman[n] ?? String(n);
  }
  if (keys.length && keys.every((k) => /^\d+$/.test(k))) return String(n);
  return letter(n - 1);
}

/* ---------- context ---------- */

type Ctx = {
  raw: Json;
  edit: (path: Path, value: unknown) => void;
  t: T;
  format: ExamFormat;
  upload: (file: File) => Promise<string>;
};
const EditorContext = createContext<Ctx | null>(null);
const useEditor = () => useContext(EditorContext)!;

/* ---------- friendly validation messages ---------- */

type Issue = { path: PropertyKey[]; message: string; code?: string; origin?: string; minimum?: unknown };

/** "reading.passages.0.groups.1.questions.2.prompt: Too small…" → "Reading › Text 1 › Q14 › question: is empty". */
export function describeIssue(issue: Issue, raw: unknown, labels: Record<string, string>, t: T): string {
  const where: string[] = [];
  const path = issue.path.filter((k): k is string | number => typeof k !== "symbol");
  for (let i = 0; i < path.length; i++) {
    const k = path[i];
    const next = path[i + 1];
    if (i === 0 && typeof k === "string" && labels[k]) {
      where.push(labels[k]);
    } else if (typeof k === "string" && typeof next === "number") {
      if (k === "questions") where.push(`${t.where.question}${str(obj(getIn(raw, path.slice(0, i + 2))).n) || next + 1}`);
      else if (k in t.where) where.push(`${t.where[k as keyof T["where"]]} ${next + 1}`);
      else where.push(`${k} ${next + 1}`);
      i++;
    } else if (typeof k === "string") {
      where.push(t.fields[k as keyof T["fields"]] ?? k);
    }
  }
  let message = issue.message;
  if (issue.code === "too_small" && issue.origin === "string") message = t.errEmpty;
  else if (issue.code === "too_small" && issue.origin === "array") message = fmt(t.errTooFew, { n: Number(issue.minimum) || 1 });
  return where.length ? `${where.join(" › ")}: ${message}` : message;
}

/* ---------- the editor ---------- */

export function ContentEditor({
  raw,
  onChange,
  format,
  t,
  labels,
  upload,
  classroomAudio,
}: {
  raw: Json;
  onChange: (json: Json) => void;
  format: ExamFormat;
  t: T;
  /** Section names in the interface language. */
  labels: Record<SectionKey, string>;
  /** Uploads an audio or image file and returns its URL. */
  upload: (file: File) => Promise<string>;
  /** The classroom player, shown on the Listening tab when the teacher plays the audio in the room. */
  classroomAudio?: React.ReactNode;
}) {
  const present = SECTION_ORDER.filter((k) => raw[k] && typeof raw[k] === "object");
  const [chosen, setChosen] = useState<SectionKey | null>(null);
  const active = chosen && present.includes(chosen) ? chosen : present[0];
  const edit = (path: Path, value: unknown) => onChange(setIn(raw, path, value));

  return (
    <EditorContext.Provider value={{ raw, edit, t, format, upload }}>
      {/* Folded by default: most tests come from an imported file and only need the answer key above.
          The fields stay mounted while folded, so nothing typed is lost. */}
      <details className={cx(ui.card, "group overflow-hidden")}>
        <summary className="flex cursor-pointer list-none items-start justify-between gap-4 px-6 py-5 select-none hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{t.title}</h2>
            <p className="mt-1 text-sm text-slate-500">{t.help}</p>
          </div>
          <span className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-indigo-600 ring-1 ring-indigo-200">
            <span className="group-open:hidden">{t.expand}</span>
            <span className="hidden group-open:inline">{t.collapse}</span>
            <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className="size-4 transition group-open:rotate-180">
              <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" />
            </svg>
          </span>
        </summary>
        <div className="border-b border-slate-100 border-t px-6">
          {present.length > 0 && (
            <div role="tablist" aria-label={t.title} className="-mb-px mt-4 flex flex-wrap gap-1">
              {present.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={k === active}
                  onClick={() => setChosen(k)}
                  className={cx(
                    "border-b-2 px-4 py-2 text-sm font-medium transition",
                    k === active
                      ? "border-indigo-600 text-indigo-700"
                      : "border-transparent text-slate-500 hover:text-slate-900",
                  )}
                >
                  {labels[k]}
                </button>
              ))}
            </div>
          )}
        </div>
        <div role="tabpanel" className="space-y-5 bg-slate-50/60 p-6">
          {!active && <p className="text-sm text-slate-500">{t.empty}</p>}
          {active === "listening" && <ListeningEditor classroomAudio={classroomAudio} />}
          {active === "reading" && <ReadingEditor />}
          {(active === "grammar" || active === "vocabulary" || active === "mcq") && <PartsEditor section={active} />}
          {active === "writing" && <WritingEditor />}
          {active === "speaking" && <SpeakingEditor />}
          {active && active !== "writing" && active !== "speaking" && <Renumber section={active} />}
        </div>
      </details>
    </EditorContext.Provider>
  );
}

/* ---------- shared pieces ---------- */

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className={ui.label}>{label}</span>
      {children}
    </label>
  );
}

function TextInput({ path, label, placeholder, className }: { path: Path; label: string; placeholder?: string; className?: string }) {
  const { raw, edit } = useEditor();
  return (
    <Field label={label} className={className}>
      <input
        type="text"
        value={str(getIn(raw, path))}
        onChange={(e) => edit(path, e.target.value)}
        placeholder={placeholder}
        className={cx(INPUT, "w-full")}
      />
    </Field>
  );
}

function NumberInput({ path, label, min, max, className }: { path: Path; label: string; min: number; max: number; className?: string }) {
  const { raw, edit } = useEditor();
  const v = getIn(raw, path);
  return (
    <Field label={label} className={className}>
      <input
        type="number"
        min={min}
        max={max}
        value={typeof v === "number" ? v : ""}
        onChange={(e) => edit(path, Number.isFinite(e.target.valueAsNumber) ? Math.round(e.target.valueAsNumber) : undefined)}
        className={cx(INPUT, "w-28")}
      />
    </Field>
  );
}

/** A box for one part / text / task, with its heading and a remove button. */
function Card({ title, onRemove, children }: { title: string; onRemove?: () => void; children: React.ReactNode }) {
  const { t } = useEditor();
  return (
    <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {onRemove && (
          <button type="button" onClick={onRemove} className="text-xs font-medium text-red-600 hover:text-red-700">
            {t.remove}
          </button>
        )}
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-xl border-2 border-dashed border-slate-200 px-4 py-3 text-sm font-medium text-slate-500 transition hover:border-indigo-300 hover:text-indigo-700"
    >
      {children}
    </button>
  );
}

/** Edit an array: add, remove (with a confirmation when it has questions), replace. */
function useList(path: Path) {
  const { raw, edit, t } = useEditor();
  const ask = useAsk();
  const items = list(getIn(raw, path));
  return {
    items,
    add: (item: Json) => edit(path, [...items, item]),
    remove: (i: number, what: string) => {
      if (!numbersIn(items[i]).length) return edit(path, items.filter((_, j) => j !== i));
      void ask({ message: fmt(t.removeConfirm, { what }), confirmLabel: t.remove, danger: true }).then(
        (ok) => ok && edit(path, items.filter((_, j) => j !== i)),
      );
    },
  };
}

/** A URL field with an Upload button and a preview. */
function MediaField({ path, label, kind }: { path: Path; label: string; kind: "audio" | "image" }) {
  const { raw, edit, t, upload } = useEditor();
  const url = str(getIn(raw, path));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(file: File) {
    setBusy(true);
    setError(null);
    try {
      edit(path, await upload(file));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <span className={ui.label}>{label}</span>
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          value={url}
          onChange={(e) => edit(path, e.target.value.trim() ? e.target.value.trim() : undefined)}
          placeholder={kind === "audio" ? t.audioPlaceholder : t.imagePlaceholder}
          aria-label={label}
          className={cx(INPUT, "min-w-0 flex-1")}
        />
        <label className={cx(ui.btn, ui.btnSecondary, "cursor-pointer", busy && "pointer-events-none opacity-60")}>
          {busy ? t.uploading : t.upload}
          <input
            type="file"
            accept={kind === "audio" ? "audio/*" : "image/*"}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void choose(f);
              e.target.value = "";
            }}
          />
        </label>
        {url && (
          <button type="button" onClick={() => edit(path, undefined)} className={cx(ui.btn, ui.btnGhost, "text-red-600")}>
            {t.remove}
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      {url && kind === "audio" && <audio controls preload="none" src={url} className="mt-2 w-full" />}
      {url && kind === "image" && (
        // eslint-disable-next-line @next/next/no-img-element -- uploaded media of unknown size
        <img src={url} alt="" className="mt-2 max-h-48 rounded-lg ring-1 ring-slate-200" />
      )}
    </div>
  );
}

/** Text kept locally while typing and saved when the field is left (for "a / b" answers). */
function CommitInput({
  value,
  onCommit,
  placeholder,
  label,
  className,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState(value);
  const [prev, setPrev] = useState(value);
  // Follow changes made elsewhere (e.g. the answer key or a new import).
  if (value !== prev) {
    setPrev(value);
    setText(value);
  }
  return (
    <input
      type="text"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onCommit(text)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (text !== value) onCommit(text);
        }
      }}
      placeholder={placeholder}
      aria-label={label}
      className={className}
    />
  );
}

/* ---------- question groups ---------- */

function GroupsEditor({ path, section }: { path: Path; section: SectionKey }) {
  const { raw, edit, t, format } = useEditor();
  const ask = useAsk();
  const groups = list(getIn(raw, path));
  const [newType, setNewType] = useState<GroupType>("mcq");
  const next = () => Math.max(0, ...numbersIn(raw[section])) + 1;

  return (
    <div className="space-y-3">
      {groups.map((g, gi) => (
        <GroupEditor
          key={gi}
          path={[...path, gi]}
          section={section}
          onRemove={
            groups.length > 1
              ? () => {
                  void ask({ message: fmt(t.removeConfirm, { what: t.groupWord }), confirmLabel: t.remove, danger: true }).then(
                    (ok) => ok && edit(path, groups.filter((_, j) => j !== gi)),
                  );
                }
              : undefined
          }
        />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={newType}
          onChange={(e) => setNewType(e.target.value as GroupType)}
          aria-label={t.type}
          className={cx(INPUT, "w-auto")}
        >
          {typesFor(section).map((x) => (
            <option key={x} value={x}>
              {typeLabel(t, x, format)}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => edit(path, [...groups, convertGroup({ questions: [{ n: next() }] }, newType)])}
          className={cx(ui.btn, ui.btnSecondary)}
        >
          {t.addGroup}
        </button>
      </div>
    </div>
  );
}

function GroupEditor({ path, section, onRemove }: { path: Path; section: SectionKey; onRemove?: () => void }) {
  const { raw, edit, t, format } = useEditor();
  const g = obj(getIn(raw, path));
  const type = (GROUP_TYPES as string[]).includes(str(g.type)) ? (g.type as GroupType) : "mcq";
  const questions = list(g.questions);
  const nums = questions.map((q) => Number(q.n)).filter(Number.isFinite);
  const range = nums.length ? (Math.min(...nums) === Math.max(...nums) ? `${nums[0]}` : `${Math.min(...nums)}–${Math.max(...nums)}`) : "";
  const keys = list(g.options).map((o) => str(o.key));

  return (
    <div className="rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <p className="mr-auto text-xs font-bold tracking-wide text-slate-500 uppercase">{fmt(t.groupHeading, { range })}</p>
        <label className="text-xs text-slate-600">
          <span className="sr-only">{t.type}</span>
          <select
            value={type}
            onChange={(e) => edit(path, convertGroup(g, e.target.value as GroupType))}
            aria-label={t.type}
            className={cx(INPUT, "w-auto py-1.5 text-sm")}
          >
            {typesFor(section).map((x) => (
              <option key={x} value={x}>
                {typeLabel(t, x, format)}
              </option>
            ))}
          </select>
        </label>
        {onRemove && (
          <button type="button" onClick={onRemove} className="pb-2 text-xs font-medium text-red-600 hover:text-red-700">
            {t.removeGroup}
          </button>
        )}
      </div>
      <div className="space-y-3">
        <TextInput path={[...path, "instructions"]} label={t.instructions} placeholder={t.instructionsPlaceholder} />
        {type === "gap" && <TextInput path={[...path, "title"]} label={t.groupTitle} placeholder={t.groupTitlePlaceholder} />}
        {type === "matching" && <MatchingOptions path={path} />}
        <ol className="space-y-2">
          {questions.map((q, qi) => (
            <QuestionEditor
              key={qi}
              path={[...path, "questions", qi]}
              type={type}
              keys={keys}
              onRemove={questions.length > 1 ? () => edit([...path, "questions"], questions.filter((_, j) => j !== qi)) : undefined}
            />
          ))}
        </ol>
        <button
          type="button"
          onClick={() =>
            edit([...path, "questions"], [...questions, newQuestion(type, Math.max(0, ...numbersIn(raw[section])) + 1)])
          }
          className="text-sm font-medium text-indigo-600 hover:text-indigo-500"
        >
          {t.addQuestion}
        </button>
      </div>
    </div>
  );
}

function MatchingOptions({ path }: { path: Path }) {
  const { raw, edit, t } = useEditor();
  const options = list(getIn(raw, [...path, "options"]));
  return (
    <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
      <TextInput path={[...path, "optionsTitle"]} label={t.optionsTitle} placeholder={t.optionsTitlePlaceholder} />
      <p className={cx(ui.label, "mt-3")}>{t.matchOptions}</p>
      <ul className="space-y-1.5">
        {options.map((o, oi) => (
          <li key={oi} className="flex gap-2">
            <input
              type="text"
              value={str(o.key)}
              onChange={(e) => edit([...path, "options", oi, "key"], e.target.value.trim())}
              aria-label={t.optionKey}
              className={cx(INPUT, "w-16 text-center font-semibold")}
            />
            <input
              type="text"
              value={str(o.text)}
              onChange={(e) => edit([...path, "options", oi, "text"], e.target.value)}
              aria-label={t.optionText}
              className={cx(INPUT, "min-w-0 flex-1")}
            />
            {options.length > 2 && (
              <button
                type="button"
                onClick={() => edit([...path, "options"], options.filter((_, j) => j !== oi))}
                aria-label={t.remove}
                className="px-2 text-slate-500 hover:text-red-600"
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => edit([...path, "options"], [...options, { key: nextKey(options.map((o) => str(o.key))), text: "" }])}
        className="mt-2 text-sm font-medium text-indigo-600 hover:text-indigo-500"
      >
        {t.addOption}
      </button>
    </div>
  );
}

function QuestionEditor({ path, type, keys, onRemove }: { path: Path; type: GroupType; keys: string[]; onRemove?: () => void }) {
  const { raw, edit, t, format } = useEditor();
  const q = obj(getIn(raw, path));
  const n = str(q.n);
  const answer = q.answer;
  const options = Array.isArray(q.options) ? q.options.map(str) : [];

  function removeOption(oi: number) {
    const next: Json = { ...q, options: options.filter((_, j) => j !== oi) };
    const a = typeof answer === "string" && /^[A-H]$/.test(answer) ? answer.charCodeAt(0) - 65 : -1;
    if (a === oi) next.answer = "";
    else if (a > oi) next.answer = letter(a - 1);
    edit(path, next);
  }

  return (
    <li className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-start gap-2">
        <input
          type="number"
          min={1}
          max={200}
          value={n}
          onChange={(e) => edit([...path, "n"], Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : undefined)}
          aria-label={t.number}
          title={t.number}
          className={cx(INPUT, "w-16 px-2 text-center font-bold")}
        />
        <input
          type="text"
          value={str(q.prompt)}
          onChange={(e) => edit([...path, "prompt"], e.target.value)}
          placeholder={type === "gap" ? t.gapPlaceholder : t.questionPlaceholder}
          aria-label={fmt(t.questionAria, { n })}
          className={cx(INPUT, "min-w-0 flex-1")}
        />
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label={t.remove} title={t.remove} className="px-2 py-2 text-slate-500 hover:text-red-600">
            ×
          </button>
        )}
      </div>

      <div className="mt-2 pl-[4.5rem]">
        {type === "mcq" && (
          <div role="radiogroup" aria-label={fmt(t.answerAria, { n })} className="space-y-1.5">
            {options.map((o, oi) => (
              <div key={oi} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`correct-${path.join("-")}`}
                  checked={answer === letter(oi)}
                  onChange={() => edit([...path, "answer"], letter(oi))}
                  aria-label={fmt(t.markCorrect, { letter: letter(oi) })}
                  title={t.correct}
                  className="size-4 accent-emerald-600"
                />
                <span className="w-4 text-sm font-semibold text-slate-600">{letter(oi)}</span>
                <input
                  type="text"
                  value={o}
                  onChange={(e) => edit([...path, "options", oi], e.target.value)}
                  aria-label={fmt(t.optionAria, { letter: letter(oi) })}
                  className={cx(INPUT, "min-w-0 flex-1 py-1.5 text-sm")}
                />
                {options.length > 2 && (
                  <button type="button" onClick={() => removeOption(oi)} aria-label={t.remove} className="px-2 text-slate-500 hover:text-red-600">
                    ×
                  </button>
                )}
              </div>
            ))}
            {options.length < 8 && (
              <button
                type="button"
                onClick={() => edit([...path, "options"], [...options, ""])}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
              >
                {t.addOption}
              </button>
            )}
            <p className="text-xs text-slate-500">{t.mcqHint}</p>
          </div>
        )}

        {(type === "tfng" || type === "ynng" || type === "matching") && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <span className="text-xs font-medium whitespace-nowrap">{t.correct}:</span>
            <select
              value={str(answer)}
              onChange={(e) => edit([...path, "answer"], e.target.value)}
              aria-label={fmt(t.answerAria, { n })}
              className={cx(INPUT, "w-auto py-1.5 text-sm", !str(answer) && "border-amber-400 bg-amber-50")}
            >
              <option value="">{t.choose}</option>
              {(type === "tfng" || type === "ynng" ? binaryChoices(type, format) : keys).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}

        {type === "gap" && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <span className="text-xs font-medium whitespace-nowrap">{t.correct}:</span>
            <CommitInput
              value={Array.isArray(answer) ? answer.map(str).join(" / ") : str(answer)}
              onCommit={(text) => {
                const all = text.split("/").map((s) => s.trim()).filter(Boolean);
                edit([...path, "answer"], all.length > 1 ? all : (all[0] ?? ""));
              }}
              placeholder={t.answerPlaceholder}
              label={fmt(t.answerAria, { n })}
              className={cx(INPUT, "min-w-0 flex-1 py-1.5 text-sm")}
            />
          </label>
        )}
      </div>
    </li>
  );
}

/** Number every question of the section 1, 2, 3… in the order shown. */
function Renumber({ section }: { section: SectionKey }) {
  const { raw, edit, t } = useEditor();
  const ask = useAsk();
  async function run() {
    if (!(await ask({ message: t.renumberConfirm, confirmLabel: t.renumber }))) return;
    let n = 0;
    const walk = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(walk);
      if (!v || typeof v !== "object") return v;
      return Object.fromEntries(
        Object.entries(v as Json).map(([k, x]) =>
          k === "questions" ? [k, list(x).map((q) => ({ ...q, n: ++n }))] : [k, walk(x)],
        ),
      );
    };
    edit([section], walk(raw[section]));
  }
  return (
    <div className="flex justify-end">
      <button type="button" onClick={run} className={cx(ui.btn, ui.btnGhost, "text-xs")}>
        {t.renumber}
      </button>
    </div>
  );
}

/* ---------- sections ---------- */

function ListeningEditor({ classroomAudio }: { classroomAudio?: React.ReactNode }) {
  const { t, raw } = useEditor();
  const parts = useList(["listening", "parts"]);
  const next = Math.max(0, ...numbersIn(raw.listening)) + 1;
  return (
    <>
      {classroomAudio}
      <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <MediaField path={["listening", "audioUrl"]} label={t.sectionAudio} kind="audio" />
        <p className="mt-1 text-xs text-slate-500">{t.sectionAudioHelp}</p>
      </div>
      {parts.items.map((_, i) => (
        <Card
          key={i}
          title={fmt(t.part, { n: i + 1 })}
          onRemove={parts.items.length > 1 ? () => parts.remove(i, fmt(t.part, { n: i + 1 })) : undefined}
        >
          <TextInput path={["listening", "parts", i, "title"]} label={t.partTitle} placeholder={t.partTitlePlaceholder} />
          <MediaField path={["listening", "parts", i, "audioUrl"]} label={t.partAudio} kind="audio" />
          <GroupsEditor path={["listening", "parts", i, "groups"]} section="listening" />
        </Card>
      ))}
      {parts.items.length < LIMITS.listening && (
        <AddButton onClick={() => parts.add({ title: "", groups: [convertGroup({ questions: [{ n: next }] }, "mcq")] })}>
          {t.addPart}
        </AddButton>
      )}
    </>
  );
}

/** Paragraphs as one text, an empty line between paragraphs. Splitting on "\n\n" and joining back is lossless while typing. */
function ParagraphsInput({ path }: { path: Path }) {
  const { raw, edit, t } = useEditor();
  const v = getIn(raw, path);
  const text = Array.isArray(v) ? v.map(str).join("\n\n") : "";
  return (
    <Field label={t.paragraphs}>
      <textarea
        value={text}
        onChange={(e) => edit(path, e.target.value.split("\n\n"))}
        onBlur={() => edit(path, text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean))}
        rows={10}
        className={cx(INPUT, "w-full leading-relaxed")}
      />
      <span className="mt-1 block text-xs text-slate-500">{t.paragraphsHelp}</span>
    </Field>
  );
}

function ReadingEditor() {
  const { raw, edit, t } = useEditor();
  const passages = useList(["reading", "passages"]);
  const next = Math.max(0, ...numbersIn(raw.reading)) + 1;
  return (
    <>
      {passages.items.map((p, i) => (
        <Card
          key={i}
          title={fmt(t.passage, { n: i + 1 })}
          onRemove={passages.items.length > 1 ? () => passages.remove(i, fmt(t.passage, { n: i + 1 })) : undefined}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <TextInput path={["reading", "passages", i, "title"]} label={t.passageTitle} />
            <TextInput path={["reading", "passages", i, "subtitle"]} label={t.subtitle} placeholder={t.subtitlePlaceholder} />
          </div>
          <ParagraphsInput path={["reading", "passages", i, "paragraphs"]} />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={Boolean(p.labelled)}
              onChange={(e) => edit(["reading", "passages", i, "labelled"], e.target.checked)}
              className="size-4 accent-indigo-600"
            />
            {t.labelled}
          </label>
          <GroupsEditor path={["reading", "passages", i, "groups"]} section="reading" />
        </Card>
      ))}
      {passages.items.length < LIMITS.reading && (
        <AddButton
          onClick={() =>
            passages.add({ title: "", paragraphs: [""], labelled: false, groups: [convertGroup({ questions: [{ n: next }] }, "mcq")] })
          }
        >
          {t.addPassage}
        </AddButton>
      )}
    </>
  );
}

/** Grammar, Vocabulary or Multiple Choice: parts of questions without a text or audio. */
function PartsEditor({ section }: { section: "grammar" | "vocabulary" | "mcq" }) {
  const { raw, t } = useEditor();
  const parts = useList([section, "parts"]);
  const next = Math.max(0, ...numbersIn(raw[section])) + 1;
  return (
    <>
      {parts.items.map((_, i) => (
        <Card
          key={i}
          title={fmt(t.part, { n: i + 1 })}
          onRemove={parts.items.length > 1 ? () => parts.remove(i, fmt(t.part, { n: i + 1 })) : undefined}
        >
          <TextInput path={[section, "parts", i, "title"]} label={t.partTitle} placeholder={t.partTitlePlaceholder} />
          <GroupsEditor path={[section, "parts", i, "groups"]} section={section} />
        </Card>
      ))}
      {parts.items.length < LIMITS[section] && (
        <AddButton onClick={() => parts.add({ title: "", groups: [convertGroup({ questions: [{ n: next }] }, "mcq")] })}>
          {t.addPart}
        </AddButton>
      )}
    </>
  );
}

function WritingEditor() {
  const { raw, edit, t, format } = useEditor();
  const ask = useAsk();
  const tasks = useList(["writing", "tasks"]);
  const rubric = list(obj(raw.writing).rubric ?? DEFAULT_RUBRIC);
  // Education Society: each question has its own points, so a question and its criterion come and go together.
  const paired = format === "education" && rubric.length === tasks.items.length;
  const remove = (i: number) => {
    const without = (items: unknown[]) => items.filter((_, j) => j !== i);
    edit(["writing"], { ...obj(raw.writing), tasks: without(tasks.items), ...(paired ? { rubric: without(rubric) } : {}) });
  };
  const add = () => {
    if (!paired) return tasks.add({ prompt: "", minWords: format === "general" ? 70 : format === "education" ? 0 : 150 });
    const n = tasks.items.length + 1;
    edit(["writing"], { ...obj(raw.writing), tasks: [...tasks.items, { prompt: "", minWords: 0 }], rubric: [...rubric, { name: `${n}-savol`, max: 30 }] });
  };
  return (
    <>
      {tasks.items.map((task, i) => (
        <Card
          key={i}
          title={fmt(t.task, { n: i + 1 })}
          onRemove={
            tasks.items.length > 1
              ? () => {
                  void ask({ message: fmt(t.removeConfirm, { what: fmt(t.task, { n: i + 1 }) }), confirmLabel: t.remove, danger: true }).then(
                    (ok) => ok && remove(i),
                  );
                }
              : undefined
          }
        >
          <Field label={t.prompt}>
            <textarea
              value={str(task.prompt)}
              onChange={(e) => edit(["writing", "tasks", i, "prompt"], e.target.value)}
              rows={5}
              className={cx(INPUT, "w-full leading-relaxed")}
            />
          </Field>
          <MediaField path={["writing", "tasks", i, "imageUrl"]} label={t.image} kind="image" />
          <div className="flex flex-wrap gap-4">
            <NumberInput path={["writing", "tasks", i, "minWords"]} label={t.minWords} min={0} max={1000} />
            {format !== "ielts" && <NumberInput path={["writing", "tasks", i, "maxWords"]} label={t.maxWords} min={1} max={2000} />}
          </div>
        </Card>
      ))}
      {tasks.items.length < LIMITS.writing && (
        <AddButton onClick={add}>{t.addTask}</AddButton>
      )}

      {format !== "ielts" && (
        <Card title={t.rubric}>
          <p className="-mt-2 text-xs text-slate-500">{t.rubricHelp}</p>
          <ul className="space-y-2">
            {rubric.map((c, ci) => (
              <li key={ci} className="flex items-center gap-2">
                <input
                  type="text"
                  value={str(c.name)}
                  onChange={(e) => edit(["writing", "rubric"], rubric.map((x, j) => (j === ci ? { ...x, name: e.target.value } : x)))}
                  aria-label={t.criterion}
                  className={cx(INPUT, "min-w-0 flex-1")}
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={typeof c.max === "number" ? c.max : ""}
                  onChange={(e) =>
                    edit(
                      ["writing", "rubric"],
                      rubric.map((x, j) => (j === ci ? { ...x, max: Math.round(e.target.valueAsNumber) || 0 } : x)),
                    )
                  }
                  aria-label={t.criterionMax}
                  className={cx(INPUT, "w-20")}
                />
                {rubric.length > 1 && (
                  <button
                    type="button"
                    onClick={() => edit(["writing", "rubric"], rubric.filter((_, j) => j !== ci))}
                    aria-label={t.remove}
                    className="px-2 text-slate-500 hover:text-red-600"
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
          {rubric.length < 8 && (
            <button
              type="button"
              onClick={() => edit(["writing", "rubric"], [...rubric, { name: "", max: 5 }])}
              className="text-sm font-medium text-indigo-600 hover:text-indigo-500"
            >
              {t.addCriterion}
            </button>
          )}
        </Card>
      )}
    </>
  );
}

function SpeakingEditor() {
  const { raw, edit, t } = useEditor();
  const parts = useList(["speaking", "parts"]);
  const next = () => Math.max(0, ...numbersIn(raw.speaking)) + 1;
  return (
    <>
      {parts.items.map((p, i) => {
        const questions = list(p.questions);
        return (
          <Card
            key={i}
            title={fmt(t.part, { n: i + 1 })}
            onRemove={parts.items.length > 1 ? () => parts.remove(i, fmt(t.part, { n: i + 1 })) : undefined}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput path={["speaking", "parts", i, "title"]} label={t.partTitle} />
              <TextInput path={["speaking", "parts", i, "instructions"]} label={t.instructions} />
            </div>
            <div className="flex flex-wrap gap-4">
              <NumberInput path={["speaking", "parts", i, "prepSeconds"]} label={t.prepSeconds} min={0} max={300} />
              <NumberInput path={["speaking", "parts", i, "answerSeconds"]} label={t.answerSeconds} min={10} max={600} />
            </div>
            <ol className="space-y-2">
              {questions.map((q, qi) => (
                <li key={qi} className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={str(q.n)}
                    onChange={(e) =>
                      edit(["speaking", "parts", i, "questions", qi, "n"], Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : undefined)
                    }
                    aria-label={t.number}
                    className={cx(INPUT, "w-16 px-2 text-center font-bold")}
                  />
                  <input
                    type="text"
                    value={str(q.prompt)}
                    onChange={(e) => edit(["speaking", "parts", i, "questions", qi, "prompt"], e.target.value)}
                    aria-label={fmt(t.questionAria, { n: str(q.n) })}
                    className={cx(INPUT, "min-w-0 flex-1")}
                  />
                  {questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => edit(["speaking", "parts", i, "questions"], questions.filter((_, j) => j !== qi))}
                      aria-label={t.remove}
                      className="px-2 text-slate-500 hover:text-red-600"
                    >
                      ×
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => edit(["speaking", "parts", i, "questions"], [...questions, { n: next(), prompt: "" }])}
              className="text-sm font-medium text-indigo-600 hover:text-indigo-500"
            >
              {t.addQuestion}
            </button>
          </Card>
        );
      })}
      {parts.items.length < LIMITS.speaking && (
        <AddButton
          onClick={() =>
            parts.add({ title: "", instructions: "", prepSeconds: 0, answerSeconds: 60, questions: [{ n: next(), prompt: "" }] })
          }
        >
          {t.addPart}
        </AddButton>
      )}
    </>
  );
}
