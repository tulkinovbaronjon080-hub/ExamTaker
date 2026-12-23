"use client";

import { createContext, Fragment, useContext } from "react";
import type { PublicGroup } from "@/lib/test-schema";
import { Icon } from "@/components/icons";

type Props = {
  groups: PublicGroup[];
  prefix: string;
  answers: Record<string, string>;
  flagged: Set<number>;
  onAnswer: (key: string, value: string) => void;
  onToggleFlag: (n: number) => void;
  onFocusQuestion: (n: number) => void;
  /** Offer NOT GIVEN in True/False and Yes/No questions. Only IELTS has it; course tests are True/False only. */
  notGiven?: boolean;
};

const letter = (i: number) => String.fromCharCode(65 + i);

/**
 * This student's order for each multiple-choice question ("R14" → [2, 0, 1]), when the test
 * shuffles options. Shuffled options show no letters, so neighbours can't compare "B".
 */
export const OptionOrderContext = createContext<Record<string, number[]> | undefined>(undefined);

/** The numbers to show when the questions are shuffled; everything else (ids, answers) keeps the test's own number. */
export const ShownNumbersContext = createContext<Record<number, number> | undefined>(undefined);

export function useShownNumber(): (n: number) => number {
  const numbers = useContext(ShownNumbersContext);
  return (n) => numbers?.[n] ?? n;
}

function rangeLabel(group: PublicGroup) {
  const ns = group.questions.map((q) => q.n);
  const min = Math.min(...ns);
  const max = Math.max(...ns);
  return min === max ? `Question ${min}` : `Questions ${min}–${max}`;
}

export function QuestionGroups(props: Props) {
  return (
    <div className="space-y-8">
      {props.groups.map((group, gi) => (
        <section key={gi} aria-label={rangeLabel(group)}>
          <h3 className="text-[15px] font-bold">{rangeLabel(group)}</h3>
          {group.instructions && (
            <p className="mt-1 text-[15px] leading-relaxed whitespace-pre-line">{group.instructions}</p>
          )}
          <div className="mt-4">
            <GroupBody group={group} {...props} />
          </div>
        </section>
      ))}
    </div>
  );
}

function GroupBody({ group, ...p }: Props & { group: PublicGroup }) {
  const shuffled = useContext(OptionOrderContext);
  const shown = useShownNumber();
  switch (group.type) {
    case "gap":
      return (
        <div className="rounded-lg border border-exam-border bg-exam-panel p-4">
          {group.title && <p className="mb-3 text-center font-semibold">{group.title}</p>}
          <ul className="space-y-3">
            {group.questions.map((q) => (
              <QuestionShell key={q.n} n={q.n} {...p} inline>
                <GapPrompt
                  prompt={q.prompt}
                  n={q.n}
                  value={p.answers[`${p.prefix}${q.n}`] ?? ""}
                  onChange={(v) => p.onAnswer(`${p.prefix}${q.n}`, v)}
                />
              </QuestionShell>
            ))}
          </ul>
        </div>
      );

    case "mcq":
      return (
        <ul className="space-y-6">
          {group.questions.map((q) => (
            <QuestionShell key={q.n} n={q.n} {...p}>
              <p className="mb-2 font-medium">{q.prompt}</p>
              <ChoiceList
                name={`${p.prefix}${q.n}`}
                n={q.n}
                choices={
                  shuffled?.[`${p.prefix}${q.n}`]?.map((i) => ({ value: letter(i), label: q.options[i] })) ??
                  q.options.map((o, i) => ({ value: letter(i), label: o, badge: letter(i) }))
                }
                value={p.answers[`${p.prefix}${q.n}`] ?? ""}
                onChange={(v) => p.onAnswer(`${p.prefix}${q.n}`, v)}
              />
            </QuestionShell>
          ))}
        </ul>
      );

    case "tfng":
    case "ynng": {
      const notGiven = p.notGiven ?? true;
      const values = [...(group.type === "tfng" ? ["TRUE", "FALSE"] : ["YES", "NO"]), ...(notGiven ? ["NOT GIVEN"] : [])];
      return (
        <>
          <TfngLegend type={group.type} notGiven={notGiven} />
          <ul className="mt-4 space-y-6">
            {group.questions.map((q) => (
              <QuestionShell key={q.n} n={q.n} {...p}>
                <p className="mb-2">{q.prompt}</p>
                <ChoiceList
                  name={`${p.prefix}${q.n}`}
                  n={q.n}
                  choices={values.map((v) => ({ value: v, label: v }))}
                  value={p.answers[`${p.prefix}${q.n}`] ?? ""}
                  onChange={(v) => p.onAnswer(`${p.prefix}${q.n}`, v)}
                />
              </QuestionShell>
            ))}
          </ul>
        </>
      );
    }

    case "matching":
      return (
        <>
          <div className="rounded-lg border border-exam-border bg-exam-panel p-4">
            {group.optionsTitle && <p className="mb-2 font-semibold">{group.optionsTitle}</p>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[15px]">
              {group.options.map((o) => (
                <Fragment key={o.key}>
                  <dt className="font-semibold">{o.key}</dt>
                  <dd>{o.text}</dd>
                </Fragment>
              ))}
            </dl>
          </div>
          <ul className="mt-4 space-y-3">
            {group.questions.map((q) => {
              const key = `${p.prefix}${q.n}`;
              return (
                <QuestionShell key={q.n} n={q.n} {...p} inline>
                  <label className="flex flex-wrap items-center gap-3">
                    <span>{q.prompt}</span>
                    <select
                      data-q={q.n}
                      value={p.answers[key] ?? ""}
                      onChange={(e) => p.onAnswer(key, e.target.value)}
                      className="min-w-24 rounded-md border border-exam-border bg-exam-panel px-2 py-1.5 font-semibold focus:outline-2 focus:outline-exam-accent"
                      aria-label={`Question ${shown(q.n)}`}
                    >
                      <option value="">{shown(q.n)}</option>
                      {group.options.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.key}
                        </option>
                      ))}
                    </select>
                  </label>
                </QuestionShell>
              );
            })}
          </ul>
        </>
      );
  }
}

function TfngLegend({ type, notGiven }: { type: "tfng" | "ynng"; notGiven: boolean }) {
  const all =
    type === "tfng"
      ? [
          ["TRUE", "if the statement agrees with the information"],
          ["FALSE", "if the statement contradicts the information"],
          ["NOT GIVEN", "if there is no information on this"],
        ]
      : [
          ["YES", "if the statement agrees with the views of the writer"],
          ["NO", "if the statement contradicts the views of the writer"],
          ["NOT GIVEN", "if it is impossible to say what the writer thinks about this"],
        ];
  const rows = notGiven ? all : all.filter(([k]) => k !== "NOT GIVEN");
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
      {rows.map(([k, v]) => (
        <Fragment key={k}>
          <dt className="font-bold">{k}</dt>
          <dd>{v}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** Wraps a question: number badge, review flag, and focus tracking for the navigator. */
function QuestionShell({
  n,
  inline,
  children,
  flagged,
  onToggleFlag,
  onFocusQuestion,
}: {
  n: number;
  inline?: boolean;
  children: React.ReactNode;
} & Pick<Props, "flagged" | "onToggleFlag" | "onFocusQuestion">) {
  const isFlagged = flagged.has(n);
  const shown = useShownNumber()(n);
  return (
    <li
      id={`q-${n}`}
      onFocusCapture={() => onFocusQuestion(n)}
      className={`group flex gap-3 scroll-mt-24 rounded-md ${inline ? "items-center" : "items-start"} ${
        isFlagged ? "outline-2 outline-offset-4 outline-dashed outline-exam-accent/60" : ""
      }`}
    >
      <span className="mt-0.5 inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md border border-exam-border px-1.5 text-sm font-bold">
        {shown}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
      {/* Always visible (touch screens have no hover), quiet until used; a 44 px target. */}
      <button
        type="button"
        onClick={() => onToggleFlag(n)}
        aria-pressed={isFlagged}
        aria-label={isFlagged ? `Question ${shown}: remove review mark` : `Question ${shown}: mark for review`}
        title={isFlagged ? "Remove review mark" : "Mark for review"}
        className={`-my-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition ${
          isFlagged
            ? "bg-exam-accent text-exam-accent-fg"
            : "text-exam-subtle hover:bg-exam-muted hover:text-exam-fg"
        }`}
      >
        <Icon name="flag" className="size-4" />
        <span className="hidden sm:inline">Review</span>
      </button>
    </li>
  );
}

function ChoiceList({
  name,
  n,
  choices,
  value,
  onChange,
}: {
  name: string;
  n: number;
  choices: { value: string; label: string; badge?: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  const shown = useShownNumber()(n);
  return (
    <div role="radiogroup" aria-label={`Question ${shown}`} className="space-y-1.5">
      {choices.map((c, i) => {
        const checked = value === c.value;
        return (
          <label
            key={c.value}
            className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition ${
              checked
                ? "border-exam-accent bg-exam-accent/10"
                : "border-exam-border bg-exam-panel hover:bg-exam-muted"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={c.value}
              checked={checked}
              data-q={i === 0 ? n : undefined}
              onChange={() => onChange(c.value)}
              className="size-4 accent-exam-accent"
            />
            {c.badge && <span className="font-bold">{c.badge}</span>}
            <span>{c.label}</span>
          </label>
        );
      })}
    </div>
  );
}

function GapPrompt({
  prompt,
  n,
  value,
  onChange,
}: {
  prompt: string;
  n: number;
  value: string;
  onChange: (v: string) => void;
}) {
  const shown = useShownNumber()(n);
  const parts = prompt.split("___");
  // Several blanks in one question ("What time ___ Tyler ___ (arrive)?") share one answer box.
  // No blank at all = a whole answer, e.g. a sentence to write → a wide box on its own line.
  const single = parts.length === 2;
  const input = (
    <input
      type="text"
      data-q={n}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={String(shown)}
      aria-label={`Question ${shown}`}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      className={`rounded-md border border-exam-border bg-exam-panel px-2 py-1 font-semibold placeholder:font-bold placeholder:text-exam-subtle focus:outline-2 focus:outline-exam-accent ${
        single ? "mx-1 inline-block w-44 text-center" : "mt-1 block w-full max-w-xl"
      }`}
    />
  );
  if (!single) {
    return (
      <span className="leading-9">
        {parts.join("______")}
        {input}
      </span>
    );
  }
  return (
    <span className="leading-9">
      {parts.map((text, i) => (
        <Fragment key={i}>
          {text}
          {i < parts.length - 1 && input}
        </Fragment>
      ))}
    </span>
  );
}
