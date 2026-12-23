"use client";

import { useState } from "react";
import { cx, ui } from "@/components/ui";
import type { Messages } from "@/i18n";
import { fmt } from "@/i18n/fmt";
import { binaryChoices, EXAM_FORMATS } from "@/lib/test-schema";

/**
 * Answer key editor: every auto-marked question with a control to set its correct answer.
 * Paper tests (e.g. a university assignment) usually come without answers, so after an
 * import the teacher fills them in here instead of editing JSON.
 */

type Json = Record<string, unknown>;
type Loc = { section: string; container: "parts" | "passages"; ci: number; gi: number; qi: number };
type Row = {
  loc: Loc;
  n: number;
  type: string;
  prompt: string;
  options: { value: string; label: string }[];
  answer: unknown;
};

type AutoSection = "listening" | "reading" | "grammar" | "vocabulary" | "mcq";
const SECTIONS: [AutoSection, "parts" | "passages"][] = [
  ["listening", "parts"],
  ["reading", "passages"],
  ["grammar", "parts"],
  ["vocabulary", "parts"],
  ["mcq", "parts"],
];

const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Json[]) : []);

function collect(raw: Json, labels: Record<AutoSection, string>): { title: string; rows: Row[] }[] {
  const out: { title: string; rows: Row[] }[] = [];
  const format = EXAM_FORMATS.find((f) => f === raw.format);
  for (const [section, container] of SECTIONS) {
    const title = labels[section];
    const s = raw[section];
    if (!s || typeof s !== "object") continue;
    const rows: Row[] = [];
    arr((s as Json)[container]).forEach((c, ci) =>
      arr(c.groups).forEach((g, gi) =>
        arr(g.questions).forEach((q, qi) => {
          const type = String(g.type ?? "");
          let options: Row["options"] = [];
          if (type === "mcq") {
            options = (Array.isArray(q.options) ? q.options : []).map((o, i) => ({
              value: String.fromCharCode(65 + i),
              label: String(o),
            }));
          } else if (type === "tfng" || type === "ynng") {
            options = binaryChoices(type, format).map((v) => ({ value: v, label: v }));
          } else if (type === "matching") {
            options = arr(g.options).map((o) => ({ value: String(o.key), label: String(o.text ?? "") }));
          }
          rows.push({
            loc: { section, container, ci, gi, qi },
            n: Number(q.n),
            type,
            prompt: String(q.prompt ?? ""),
            options,
            answer: q.answer,
          });
        }),
      ),
    );
    if (rows.length) out.push({ title, rows });
  }
  return out;
}

function filled(row: Row): boolean {
  if (row.type === "gap") {
    return Array.isArray(row.answer) ? row.answer.some((a) => String(a).trim()) : Boolean(String(row.answer ?? "").trim());
  }
  return row.options.some((o) => o.value === row.answer);
}

export function AnswerKey({
  raw,
  onChange,
  t,
  sections: labels,
}: {
  raw: Json;
  onChange: (json: Json) => void;
  t: Messages["answerKey"];
  /** Section names in the interface language. */
  sections: Record<AutoSection, string>;
}) {
  const [onlyMissing, setOnlyMissing] = useState(false);
  const sections = collect(raw, labels);
  const rows = sections.flatMap((s) => s.rows);
  if (!rows.length) return null;
  const missing = rows.filter((r) => !filled(r)).length;

  function setAnswer(loc: Loc, answer: unknown) {
    const json = JSON.parse(JSON.stringify(raw)) as Json;
    const containers = (json[loc.section] as Json)[loc.container] as Json[];
    const questions = (containers[loc.ci].groups as Json[])[loc.gi].questions as Json[];
    questions[loc.qi] = { ...questions[loc.qi], answer };
    onChange(json);
  }

  return (
    <details open={missing > 0} className="border-t border-slate-100">
      <summary className="flex cursor-pointer items-center gap-3 px-6 py-3 text-sm font-medium text-slate-700 select-none hover:text-slate-900">
        <span>{t.title}</span>
        <span
          className={cx(
            "rounded-full px-2 py-0.5 text-xs font-semibold",
            missing ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800",
          )}
        >
          {fmt(t.answered, { done: rows.length - missing, total: rows.length })}
        </span>
      </summary>
      <div className="px-6 pb-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <p>
            {t.help} <kbd className="rounded bg-slate-100 px-1">/</kbd> {t.example}
          </p>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={onlyMissing}
              onChange={(e) => setOnlyMissing(e.target.checked)}
              className="size-3.5 accent-indigo-600"
            />
            {t.onlyMissing}
          </label>
        </div>
        <div className="space-y-5">
          {sections.map((s) => {
            const list = onlyMissing ? s.rows.filter((r) => !filled(r)) : s.rows;
            if (!list.length) return null;
            return (
              <section key={s.title}>
                <h3 className="mb-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">{s.title}</h3>
                <ol className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                  {list.map((row) => (
                    <li
                      key={`${row.loc.ci}-${row.loc.gi}-${row.loc.qi}`}
                      className={cx(
                        "grid gap-2 px-3 py-2.5 sm:grid-cols-[2rem_1fr_auto] sm:items-center",
                        !filled(row) && "bg-amber-50/60",
                      )}
                    >
                      <span className="text-sm font-bold text-slate-700 tabular-nums">{row.n}</span>
                      <span className="min-w-0 truncate text-sm text-slate-600" title={row.prompt}>
                        {row.prompt}
                      </span>
                      {row.type === "gap" ? (
                        <GapAnswer
                          n={row.n}
                          section={s.title}
                          value={row.answer}
                          onCommit={(v) => setAnswer(row.loc, v)}
                          t={t}
                        />
                      ) : (
                        <div className="flex flex-wrap gap-1" role="group" aria-label={fmt(t.questionAria, { section: s.title, n: row.n })}>
                          {row.options.map((o) => {
                            const on = row.answer === o.value;
                            const letter = row.type === "mcq" || row.type === "matching";
                            return (
                              <button
                                key={o.value}
                                type="button"
                                aria-pressed={on}
                                title={o.label}
                                onClick={() => setAnswer(row.loc, o.value)}
                                className={cx(
                                  "max-w-48 truncate rounded-md px-2 py-1 text-xs font-medium ring-1 transition",
                                  on
                                    ? "bg-indigo-600 text-white ring-indigo-600"
                                    : "bg-white text-slate-700 ring-slate-200 hover:ring-indigo-300",
                                )}
                              >
                                {letter ? (
                                  <>
                                    <strong>{o.value}</strong>
                                    {row.type === "mcq" && <span className="font-normal"> {o.label}</span>}
                                  </>
                                ) : (
                                  o.label
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      </div>
    </details>
  );
}

/** Typed answer; saved when the field loses focus or Enter is pressed (so "a / b" can be typed). */
function GapAnswer({
  n,
  section,
  value,
  onCommit,
  t,
}: {
  n: number;
  section: string;
  value: unknown;
  onCommit: (v: string | string[]) => void;
  t: Messages["answerKey"];
}) {
  const shown = Array.isArray(value) ? value.join(" / ") : String(value ?? "");
  const [text, setText] = useState(shown);
  const [prev, setPrev] = useState(shown);
  // Follow changes made elsewhere (e.g. a new import).
  if (shown !== prev) {
    setPrev(shown);
    setText(shown);
  }
  const commit = () => {
    const list = text
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    const next = list.length > 1 ? list : (list[0] ?? "");
    if ((Array.isArray(next) ? next.join(" / ") : next) !== shown) onCommit(next);
  };
  return (
    <input
      type="text"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
      placeholder={t.placeholder}
      aria-label={fmt(t.answerAria, { section, n })}
      className={cx(ui.input, "w-full py-1.5 text-sm sm:w-64")}
    />
  );
}
