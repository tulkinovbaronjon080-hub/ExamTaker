import type { AttemptFeedback, CriteriaScores, SectionKey } from "@/db/schema";
import { groupsOf, QUESTION_SECTIONS, type QuestionGroup, type QuestionSectionKey, type TestContent } from "./test-schema";

/** Normalise a typed answer: case-insensitive, trimmed, single spaces, no trailing full stop. */
export function normalizeAnswer(value: string): string {
  return value
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;:!]+$/, "");
}

/** Accepted answers for one question, already normalised. */
function acceptedAnswers(group: QuestionGroup, answer: string | string[]): string[] {
  const list = Array.isArray(answer) ? answer : [answer];
  if (group.type === "gap") {
    // Also accept versions without spaces/hyphens for things like phone numbers and "off-peak".
    return list.flatMap((a) => {
      const n = normalizeAnswer(a);
      return [n, n.replace(/[\s-]/g, "")];
    });
  }
  return list.map(normalizeAnswer);
}

const APOSTROPHES = /['‘’`´ʻʼ′]/g;

/**
 * A word translated into Uzbek: "o‘qituvchi", "o'qituvchi" and "oqituvchi" are the same, as the sign is hard to type.
 * Several translations ("jamoa, mahalla") are right when every one of them is.
 */
function isTranslation(given: string, answers: string[]): boolean {
  const plain = (s: string) => normalizeAnswer(s.replace(APOSTROPHES, "")).replace(/[\s-]/g, "");
  const right = new Set(answers.map(plain));
  if (right.has(plain(given))) return plain(given).length > 0;
  const parts = given.split(/[,;/]|\s+yoki\s+/i).map(plain).filter(Boolean);
  return parts.length > 0 && parts.every((p) => right.has(p));
}

/** The words of a sentence; short and full forms are the same ("wasn't" = "was not", "there's" = "there is"). */
const wordsOf = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[‘’`´ʻʼ′]/g, "'")
    .replace(/\b(?:can't|cannot)\b/g, "can not")
    .replace(/\bwon't\b/g, "will not")
    .replace(/n't\b/g, " not")
    .replace(/\bthere's\b/g, "there is")
    .match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];
const withoutHints = (s: string) => s.replace(/\([^)]*\)/g, " ");
/** A blank in a question: "___", "........" or "…". */
const BLANK = /_{3,}|\.{3,}|…+/g;

/**
 * A question with several blanks whose key gives one piece per blank, "didn't / ordered": "/" does not mean "or" here,
 * the student must write every piece. Null when the key has whole answers ("did arrive"), or spellings of one answer
 * ("wasn't / was not").
 */
export function answerPieces(answers: string[], prompt: string): string[][] | null {
  const blanks = prompt.match(BLANK)?.length ?? 0;
  if (blanks < 2) return null;
  const pieces = [...new Map(answers.map((a) => [wordsOf(a).join(" "), a] as const)).entries()].filter(([words]) => words);
  // "didn't" is one written word: it cannot fill two blanks.
  const onlyPart = pieces.some(([, a]) => (a.match(/[\p{L}\p{N}'‘’`´ʻʼ′]+/gu)?.length ?? 0) < blanks);
  return pieces.length === blanks && onlyPart ? pieces.map(([words]) => words.split(" ")) : null;
}

/** Every piece is there, in any order (a key may list them the other way round), each in its own place. */
function hasPieces(said: string[], pieces: string[][]): boolean {
  const left: (string | null)[] = [...said];
  return [...pieces]
    .sort((a, b) => b.length - a.length)
    .every((piece) => {
      const at = left.findIndex((_, i) => piece.every((w, j) => left[i + j] === w) && (piece.includes("not") || left[i + piece.length] !== "not"));
      if (at < 0) return false;
      left.fill(null, at, at + piece.length);
      return true;
    });
}

/**
 * A student who wrote a sentence where only the missing words were asked for: right when the asked words are in it
 * ("My cousins lived in France" for "lived"). Not when it turns the meaning round ("did not live"), puts the verb
 * from the brackets before the answer ("live lived"), or the words only come from the question itself.
 */
export function answerInSentence(given: string, answers: string[], prompt: string): boolean {
  // Students may copy the hint in brackets along with the sentence.
  const said = wordsOf(withoutHints(given));
  const question = wordsOf(withoutHints(prompt));
  const blanks = prompt.match(BLANK)?.length ?? 0;
  const hints = [...prompt.matchAll(/\(([^)]*)\)/g)].map((m) => wordsOf(m[1]).filter((w) => w !== "not")).filter((h) => h.length === 1);
  const starts = (words: string[], asked: string[]) => words.flatMap((_, i) => (asked.every((w, j) => words[i + j] === w) ? [i] : []));

  const pieces = answerPieces(answers, prompt);
  if (pieces) return hasPieces(said, pieces);

  // Several blanks share one answer ("What time ___ Tyler ___?" = "did arrive", also written "did / arrive"):
  // when the key has the whole answer, one half of it in a sentence is not enough.
  const all = answers.map(wordsOf).filter((a) => a.length > 0);
  const whole = all.filter((a) => a.length >= blanks);
  return (blanks > 1 && whole.length ? whole : all).some((asked) => {
    if (said.includes("not") && !asked.includes("not") && !question.includes("not")) return false;
    if (said.includes("never") && !asked.includes("never") && !question.includes("never")) return false;
    if (blanks > 1) {
      // The words may stand apart in the sentence, in the same order.
      let found = 0;
      for (const w of said) if (w === asked[found]) found++;
      return found === asked.length;
    }
    const places = starts(said, asked).filter((i) => !hints.some(([h]) => said[i - 1] === h && !question.includes(h)));
    // With a blank, the same words elsewhere in the question are not the student's answer. Without one ("put the
    // words in order"), the question may well contain them.
    return places.length > (blanks ? starts(question, asked).length : 0);
  });
}

export type MarkedQuestion = {
  n: number;
  key: string;
  given: string;
  correct: string;
  isCorrect: boolean;
};

export function markGroups(
  prefix: string,
  groups: QuestionGroup[],
  answers: Record<string, string>,
  /** Typed answers may be a whole sentence with the asked words in it (see answerInSentence). */
  sentences = false,
  /** Typed answers are translations into Uzbek (see isTranslation). */
  translations = false,
): MarkedQuestion[] {
  const out: MarkedQuestion[] = [];
  for (const g of groups) {
    for (const q of g.questions) {
      const key = `${prefix}${q.n}`;
      const given = answers[key] ?? "";
      const accepted = acceptedAnswers(g, q.answer);
      const norm = normalizeAnswer(given);
      const isCorrect =
        norm.length > 0 &&
        (translations && g.type === "gap"
          ? isTranslation(given, [q.answer].flat())
          : sentences && g.type === "gap" && answerPieces([q.answer].flat(), q.prompt)
          ? answerInSentence(given, [q.answer].flat(), q.prompt) // one piece alone is not the answer
          : accepted.includes(norm) ||
            (g.type === "gap" &&
              (accepted.includes(norm.replace(/[\s-]/g, "")) ||
                (sentences && answerInSentence(given, [q.answer].flat(), q.prompt)))));
      out.push({
        n: q.n,
        key,
        given,
        correct: Array.isArray(q.answer) ? q.answer.join(" / ") : q.answer,
        isCorrect,
      });
    }
  }
  return out.sort((a, b) => a.n - b.n);
}

export function markListening(content: TestContent, answers: Record<string, string>) {
  if (!content.listening) return null;
  return markGroups(
    "L",
    content.listening.parts.flatMap((p) => p.groups),
    answers,
  );
}

export function markReading(content: TestContent, answers: Record<string, string>) {
  if (!content.reading) return null;
  return markGroups(
    "R",
    content.reading.passages.flatMap((p) => p.groups),
    answers,
  );
}

/* ------------------------------------------------------------------ */
/* Raw score → band conversion (out of 40).                            */
/* Tests with fewer than 40 questions are scaled proportionally.       */
/* ------------------------------------------------------------------ */

// [minimum raw score, band], highest first.
const LISTENING_TABLE: [number, number][] = [
  [39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6],
  [18, 5.5], [16, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [2, 2], [1, 1],
];

const ACADEMIC_READING_TABLE: [number, number][] = [
  [39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5], [23, 6],
  [19, 5.5], [15, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [2, 2], [1, 1],
];

function toBand(table: [number, number][], raw: number, total: number): number {
  if (total <= 0) return 0;
  const scaled = total === 40 ? raw : Math.round((raw / total) * 40);
  for (const [min, band] of table) if (scaled >= min) return band;
  return 0;
}

export const listeningBand = (raw: number, total: number) => toBand(LISTENING_TABLE, raw, total);
export const readingBand = (raw: number, total: number) => toBand(ACADEMIC_READING_TABLE, raw, total);

/** IELTS rounding: average to the nearest half band (.25 rounds up to .5, .75 up to the next whole). */
export function roundToHalf(value: number): number {
  return Math.round(value * 2 + 1e-9) / 2;
}

/** A task band is the average of its four criteria, rounded down to the nearest half band. */
export function taskBand(c: CriteriaScores): number {
  return Math.floor(((c.ta + c.cc + c.lr + c.gra) / 4) * 2 + 1e-9) / 2;
}

/** Task 2 counts twice as much as Task 1. */
export function writingBand(task1?: CriteriaScores, task2?: CriteriaScores): number | null {
  if (task1 && task2) return roundToHalf((taskBand(task1) + 2 * taskBand(task2)) / 3);
  if (task2) return taskBand(task2);
  if (task1) return taskBand(task1);
  return null;
}

/** Average of the given skill bands, IELTS-rounded. Null until every one of them has a band. */
export function overallBand(bands: (number | null | undefined)[]): number | null {
  if (bands.length === 0 || bands.some((b) => b == null)) return null;
  return roundToHalf((bands as number[]).reduce((s, b) => s + b, 0) / bands.length);
}

type SkillBands = {
  listeningBand: number | null;
  readingBand: number | null;
  writingBand: number | null;
  speakingBand: number | null;
};

/** Skills that count towards the overall band: only the sections this test includes. */
export function includedSkills(content: TestContent) {
  return {
    listening: Boolean(content.listening),
    reading: Boolean(content.reading),
    writing: Boolean(content.writing),
    speaking: Boolean(content.speaking),
  };
}

/** Overall band over the skills in this test (e.g. Listening + Reading only when Writing/Speaking are left out). */
export function overallFor(content: TestContent, b: SkillBands): number | null {
  const s = includedSkills(content);
  const bands: (number | null)[] = [];
  if (s.listening) bands.push(b.listeningBand);
  if (s.reading) bands.push(b.readingBand);
  if (s.writing) bands.push(b.writingBand);
  if (s.speaking) bands.push(b.speakingBand);
  return overallBand(bands);
}

/** Writing and Speaking are marked by a teacher; Listening and Reading are marked automatically. */
export function needsTeacher(content: TestContent): boolean {
  return Boolean(content.writing || content.speaking);
}

/* ------------------------------------------------------------------ */
/* General English: points instead of bands.                           */
/* ------------------------------------------------------------------ */

const ANSWER_PREFIX: Record<QuestionSectionKey, string> = { listening: "L", reading: "R", grammar: "G", vocabulary: "V", mcq: "M" };

/** Course tests (General English, Academic English, Education Society) give points; IELTS gives bands. */
export const usesPoints = (content: TestContent) => (content.format ?? "ielts") !== "ielts"; // tests saved before there were formats have none

/** Each section is worth 20 points unless the teacher sets another value. */
export const DEFAULT_SECTION_POINTS = 20;

/** Marking criteria used when a General English writing task has none of its own (4 × 5 = 20 points). */
export const DEFAULT_RUBRIC = [
  { name: "Task Achievement", max: 5 },
  { name: "Grammar", max: 5 },
  { name: "Vocabulary and Spelling", max: 5 },
  { name: "Punctuation", max: 5 },
];

export function writingRubric(content: TestContent) {
  return content.writing?.rubric ?? DEFAULT_RUBRIC;
}

/** The criteria a writing's saved scores belong to (the test's own when it was marked before they were noted). */
export function markedRubric(content: TestContent, feedback: AttemptFeedback) {
  return feedback.writingCriteria ?? writingRubric(content);
}

/** The saved scores fit the criteria the test has now, name by name. */
export function marksAreCurrent(content: TestContent, feedback: AttemptFeedback): boolean {
  const then = markedRubric(content, feedback);
  const now = writingRubric(content);
  return then.length === now.length && then.every((c, i) => c.name === now[i].name && c.max === now[i].max);
}

/** Answers of one auto-marked section (null if the test does not have it). */
export function markSection(content: TestContent, section: QuestionSectionKey, answers: Record<string, string>) {
  const groups = groupsOf(content, section);
  return groups ? markGroups(ANSWER_PREFIX[section], groups, answers, section === "grammar", content.format === "education") : null;
}

/** Sections of a General English test, in exam order, with the most points each can give. */
export function generalSections(content: TestContent): { key: SectionKey; max: number }[] {
  const out: { key: SectionKey; max: number }[] = [];
  for (const key of QUESTION_SECTIONS) {
    if (content[key]) out.push({ key, max: content[key].points ?? DEFAULT_SECTION_POINTS });
  }
  if (content.writing) out.push({ key: "writing", max: writingRubric(content).reduce((s, c) => s + c.max, 0) });
  return out;
}

/** Points for the automatically marked sections: correct answers × (section points ÷ questions). */
export function autoPoints(content: TestContent, answers: Record<string, string>): Partial<Record<SectionKey, number>> {
  const out: Partial<Record<SectionKey, number>> = {};
  for (const key of QUESTION_SECTIONS) {
    const marked = markSection(content, key, answers);
    if (!marked?.length) continue;
    const max = content[key]?.points ?? DEFAULT_SECTION_POINTS;
    out[key] = Math.round((marked.filter((m) => m.isCorrect).length / marked.length) * max * 10) / 10;
  }
  return out;
}

/** Total and maximum; total is null until every section has its points. */
export function generalTotal(content: TestContent, points: Partial<Record<SectionKey, number>>) {
  const sections = generalSections(content);
  const max = sections.reduce((s, x) => s + x.max, 0);
  const done = sections.every((s) => points[s.key] != null);
  const total = done ? Math.round(sections.reduce((s, x) => s + (points[x.key] ?? 0), 0) * 10) / 10 : null;
  return { total, max };
}

export const formatPoints = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}
