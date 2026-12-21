/**
 * Reads a General English course test (university assignment style) from plain text,
 * e.g. the text of a Word file:
 *
 *   SECTION 1. LISTENING (20 points)
 *   Questions 1-5. Listen to two people in a bookshop. Choose A, B, or C.
 *   1   Wendy first visited the bookshop ________.
 *       A  when she was 13     B  30 years ago     C  when she was 30
 *   SECTION 3. GRAMMAR (20 points)
 *   1   Underline / Circle the correct word or phrase.      ← a numbered task heading
 *   1   Can you buy some pasta? There's any / none in the cupboard.
 *   …
 *   ANSWER KEY
 *   Listening: 1 B, 2 C, 3 A …
 *
 * The final exam layout is read too: "Task 1." headings, options "a) … b) … c)" (also on the question's own
 * line), questions numbered by Word itself (their numbers are not in the text, so a line with a gap is the
 * next question) and an answer key such as "Section 1: Listening" followed by "1. b" lines.
 *
 * Paper-only parts (exam rules, draft space, "MARKER USE ONLY") are skipped.
 * Answers come from an ANSWER KEY at the end, from "= answer" after a question,
 * from a * or ✓ after the correct option — or the teacher fills them in in the editor.
 */
import { cleanLine, GROUP_RE, type ImportResult, minutesIn, splitAnswers } from "./template";

type Sec = "listening" | "reading" | "grammar" | "vocabulary" | "mcq" | "writing";
const SECTION_ORDER: Sec[] = ["listening", "reading", "grammar", "vocabulary", "mcq", "writing"];
/** What multiple choice is worth in an Academic English test when the document does not say (with writing: 100). */
const ACADEMIC_MCQ_POINTS = 80;
const DEFAULT_MINUTES: Record<Sec, number> = { listening: 20, reading: 25, grammar: 15, vocabulary: 15, mcq: 40, writing: 30 };
const SECTION_NAME: Record<Sec, string> = {
  listening: "Listening",
  reading: "Reading",
  grammar: "Grammar",
  vocabulary: "Vocabulary",
  mcq: "Multiple Choice",
  writing: "Writing",
};

export const GENERAL_TEMPLATE_NOTES = [
  "# HOW TO USE THIS TEMPLATE — lines starting with # are notes and are ignored. You can delete them.",
  "# 1. Start each section with a heading such as: SECTION 1. LISTENING (20 points). Sections: LISTENING, READING, GRAMMAR, VOCABULARY, WRITING.",
  "#    Add the time if you like: SECTION 3. GRAMMAR (20 points, 15 minutes). You can also set times in the editor.",
  "# 2. Inside a section, start each task with Task 1. and its instruction, e.g. Task 1. Complete the sentences. (5 points)",
  "# 3. Number the questions 1, 2, 3 … (Word's own numbering works too). Use ___ for a gap.",
  "# 4. Multiple choice: options a) b) c) under the question, on one line (a) 6 pm   b) 7 pm) or one per line.",
  "# 5. Choose the correct word: write both words with a slash: There isn't some / any milk.",
  "# 6. Tick the correct word: a jar □ carton □ of jam.",
  "# 7. Matching: questions first (Speaker 1 ___), then the list A, B, C … after them.",
  "# 8. Writing: the task text, then a line like Write 70-100 words. Marking criteria: Task Achievement: ___ / 5 points.",
  "# 9. Correct answers go in an ANSWER KEY at the end (as below: one section after another, 1. b, 2. went …),",
  "#    or after a question: = answer, or a * after the correct option.",
  "#    You can also leave them out and fill them in in the editor. Paper-only parts (rules, draft space) are skipped.",
];

export const ACADEMIC_TEMPLATE_NOTES = [
  "# HOW TO USE THIS TEMPLATE — lines starting with # are notes and are ignored. You can delete them.",
  "# 1. The test has two sections: MULTIPLE CHOICE and WRITING. You can set their points and minutes in the heading or in the editor.",
  "# 2. Number the questions yourself (1, 2, 3 …). Put the options A, B, C, D under each question, one per line or on one line. Use ___ for a gap.",
  "# 3. Writing: the task text, then a line like Write 150-200 words, then the marking criteria.",
  "# 4. Correct answers go in an ANSWER KEY at the end (as below), or put a * after the correct option. You can also fill them in in the editor.",
];

/** The same test as SAMPLE_ACADEMIC, as a teacher would type it. */
export const ACADEMIC_TEMPLATE_SAMPLE = `ACADEMIC ENGLISH — MIDTERM TEST

SECTION 1. MULTIPLE CHOICE (80 points, 40 minutes)
Choose the correct answer, A, B, C or D.
1. Which sentence is the most suitable for an academic essay?
A) Kids nowadays are always on their phones.
B) Many young people use smartphones every day.
C) I think phones are awesome!
D) Phones? Everybody's got one.
2. The results were unexpected; ___, the researchers repeated the experiment.
A) therefore	B) although	C) because	D) despite
3. What does a thesis statement do?
A) It lists the sources.
B) It gives the main idea of the essay.
C) It repeats the title.
D) It thanks the reader.
4. The study ___ that sleep improves memory.
A) suggest	B) suggesting	C) suggests	D) to suggest

SECTION 2. WRITING (20 points, 40 minutes)
Some people believe that university education should be free for everyone.
To what extent do you agree or disagree? Give reasons and examples.
Write 150-200 words.
Writing criteria
Task Achievement: _____ / 5 points
Grammar: _____ / 5 points
Vocabulary and Spelling: _____ / 5 points
Punctuation: _____ / 5 points

ANSWER KEY
Multiple choice: 1 B, 2 A, 3 B, 4 C
`;

/** The final exam layout: the downloadable template. It imports as a complete test. */
export const GENERAL_TEMPLATE_SAMPLE = `FINAL EXAM — GENERAL ENGLISH

SECTION 1. LISTENING (20 points). There are 6 multiple-choice questions in this section.
Task 1. You will hear a conversation between two friends. For questions 1–3, circle the correct answer: a, b or c.
1.	Where are Tom and Lucy?
a) In a café.	b) At a bus stop.	c) In a library.
2.	What does Lucy study?
a) Music.	b) History.	c) Medicine.
3.	When is Tom going to visit his aunt?
a) On Friday.
b) On Saturday.
c) On Sunday.
Task 2. You will hear three different people talking. For questions 4–6, circle the correct answer: a, b or c.
4.	Speaker 1: What does the speaker do in the evening?
a) Watches TV.	b) Goes running.	c) Cooks dinner.
5.	Speaker 2: Which season does the speaker like?
a) Spring	b) Summer	c) Winter
6.	Speaker 3: How does the speaker go to work?
a) By bus.	b) By bike.	c) On foot.

SECTION 2. READING (20 points).

A day at the market

Every Saturday morning my grandfather and I go to the big market in the centre of our town. We leave home at seven o’clock because the best fruit is gone by nine.

First we buy bread from a small bakery near the gate. Then we look for apples, pears and fresh herbs. My grandfather always talks to the farmers and asks about the weather.

At the end we sit in a café and drink hot tea. Next week my cousin is going to come with us for the first time.

Task 1. Complete the sentences with ONE word from the text. (10 points)
They go to the market every __________ morning.
First they buy __________ from a small bakery.
Next week the writer’s __________ is going to come with them.
Task 2. Read the text and decide whether the following statements are True (T) or False (F). (10 points)
4. They leave home at nine o’clock.
A) True	B) False
5. The grandfather talks to the farmers.
A) True	B) False
6. They drink coffee in a café. A) True	B) False

SECTION 3: GRAMMAR (10 points)
Task 1. Complete the sentences with the correct form of the verbs in brackets. (5 points)
My mother usually __________ (cook) dinner at six o’clock.
Look! It __________ (snow) outside.
We __________ (see) a good film last night.
Task 2. Choose the correct answer: a, b, c or d. (5 points)
4. There isn’t __________ bread in the kitchen.
a) many	b) a	c) some	d) any
5. __________ pen is this?a) Who’s	b) Whose	c) Who	d) Which of

SECTION 4: VOCABULARY (10 points)
Complete the sentences with the correct word. The first letter of the missing word is given.
You can buy medicine at a p__________.
We sleep in the b__________.
The opposite of hot is __________.

SECTION 5. WRITING (20 points)
Write a short paragraph with the title My Favourite Place with 50–70 words. Use the Present Simple and Past Simple. Write complete sentences to answer the questions below.
1. Where is your favourite place? (Present Simple)
2. When did you first go there? (Past Simple)
3. Why do you like it? (Present Simple)

Answer key
Section 1: Listening
1. a
2. c
3. b
4. b
5. a
6. c
Section 2: Reading
1. Saturday
2. bread
3. cousin
4. B – False
5. A – True
6. B – False
Section 3: Grammar
1. cooks
2. is snowing
3. saw
4. D – any
5. B – Whose
Section 4: Vocabulary
1. pharmacy
2. bedroom
3. cold
`;

/** The older assignment layout ("Questions 1-5.", numbered tasks, A B C options, matching); still read the same way. */
export const GENERAL_ASSIGNMENT_SAMPLE = `ASSIGNMENT 1 — GENERAL ENGLISH

SECTION 1. LISTENING (20 points, 15 minutes)
Questions 1-2. Listen to two friends in a café. Choose A, B, or C.
1	Sara usually drinks ________.
A  tea	B  coffee	C  juice
2	They meet every ________.
A  Monday	B  Friday	C  Sunday
Questions 3-5. Listen to three people. Match each speaker with a sentence.
1	Speaker 1	___
2	Speaker 2	___
3	Speaker 3	___
A	lost a phone on holiday.
B	cooked dinner for the family.
C	watched a film at home.

SECTION 2. READING (20 points, 20 minutes)
1   Read the text and choose A, B, or C.
A NEW SPORTS CENTRE
The new sports centre in Park Street opens on Saturday. It has a swimming pool, a gym and two tennis courts. Students pay half price from Monday to Friday.
The café on the first floor sells sandwiches, fruit and cold drinks. There is a free car park behind the building.
1   The sports centre has a swimming pool.
A  True	B  False	C  Doesn't say
2   The café is on the ground floor.
A  True	B  False	C  Doesn't say
2   Answer the questions. Write ONE word.
3   Which day does the centre open? ________
4   Where is the car park? ________ the building

SECTION 3. GRAMMAR (20 points, 15 minutes)
1   Underline / Circle the correct word.
1   There isn't some / any milk in the fridge.
2   She doesn't have much / many free time.
2   Complete the sentences. Use the past simple form of the verb in brackets.
Example: Harry didn't like (not like) the food.
3   We ________ (go) to the beach yesterday.
4   I ________ (not see) the film.

SECTION 4. VOCABULARY (20 points, 10 minutes)
1   Write the past simple form of the verbs.
1   buy   ________
2   take  ________
2   Tick (✓) the correct word.
Example: a tin □✓ carton □ of tuna
3   a jar □ carton □ of jam
4   a packet □ tin □ of crisps

SECTION 5. WRITING (20 points, 30 minutes)
MY BEST HOLIDAY
Write a short blog post about your best holiday. Use the past simple.
Write 70-100 words.
Where did you go and who were you with? What did you do there? Why was it special?
MARKER USE ONLY:
Task Achievement: _____ / 5 points
Grammar: _____ / 5 points
Vocabulary and Spelling: _____ / 5 points
Punctuation: _____ / 5 points

ANSWER KEY
Listening: 1 B, 2 C, 3 B, 4 C, 5 A
Reading: 1 A, 2 B, 3 Saturday, 4 behind
Grammar: 1 any, 2 much, 3 went, 4 didn't see / did not see
Vocabulary: 1 bought, 2 took, 3 jar, 4 packet
`;

/* ------------------------------------------------------------------ */

const SECTION_HEADING_RE =
  /^(?:(?:section|part|bo['‘’]?lim)\s*\d{0,2}\s*[.:)\-–—]?\s*)?(listening|reading|grammar|vocabulary|writing|speaking)\b(.*)$/i;
const HEADING_WORDS = /\b(?:questions?|section|test|part|points?|pts|marks?|ball|min|mins|minutes?|daqiqa|daq|and|time)\b/gi;
const KEY_SECTION_RE =
  /^(?:(?:section|part)\s*\d{0,2}\s*[.:)\-–—]?\s*)?(listening|reading|grammar|vocabulary|writing)\b\s*(?:\([^)]*\))?\s*[:.\-–—]?\s*(.*)$/i;
const ACADEMIC_HEADING_RE =
  /^(?:(?:section|part|bo['‘’]?lim)\s*\d{0,2}\s*[.:)\-–—]?\s*)?(multiple[\s-]*choice|mcqs?|listening|reading|grammar|vocabulary|writing|speaking)\b(.*)$/i;
const ACADEMIC_KEY_RE =
  /^(?:(?:section|part)\s*\d{0,2}\s*[.:)\-–—]?\s*)?(multiple[\s-]*choice(?:\s+questions?)?|mcqs?|grammar|vocabulary|reading)\b\s*(?:\([^)]*\))?\s*[:.\-–—]?\s*(.*)$/i;
const ANSWER_KEY_RE =
  /^(?:(?:sections?\s*\d[\d\s,–—-]*[:.]?\s*)?(?:objective\s+|correct\s+)?(?:answer\s*key|answers)|key|javoblar(?:\s*kaliti)?)\s*[:.]?$/i;
/** "Task 1. Complete the sentences … (5 points)": a task inside a section. */
const TASK_HEAD_RE = /^task\s*(\d{1,2})\s*[.:)]?\s*(.*)$/i;
/** "(20 points). There are 10 questions …" after a section name: still the heading. */
const HEADING_TAIL_RE = /^\s*\([^)]*\)\s*[.:]?(?:\s+\S.*)?$/;
const stripPoints = (s: string) => s.replace(/\s*\(\s*\d{1,3}\s*(?:points?|pts|marks?|ball)\s*\)\s*\.?\s*$/i, "").trim();
/** A letter answer written with its option: "B – False", "D) in front of". */
const LETTER_WITH_TEXT_RE = /^\(?([A-H])\)?\s*[–—\-.:)]\s*\S/i;
const GREETING_RE = /^(?:hi|hello|dear)\b/i;
const MARKER_RE = /^(?:marker\s*use\s*only|(?:writing|marking|assessment)\s+criteria|baholash\s+mezonlari|for\s+(?:the\s+)?(?:teacher|marker)|draft\s*\/\s*notes)/i;
const RUBRIC_RE = /^(.{3,60}?)\s*:\s*[_.\s]*\/\s*(\d{1,3})\s*(?:points?|pts|marks?|ball)?\s*$/i;
/** A looser criterion, read only under "Writing criteria": "2. Grammar- 5", "Task achievement 5 scores". */
const LOOSE_RUBRIC_RE = /^(?:\d\s*[.)]\s*)?([a-z][^:/()\d]{2,58}?)\s*[:\-–—]?\s*(\d{1,2})\s*(?:points?|scores?|pts|marks?|ball)?\s*$/i;

/** A marking criterion of the Writing section, or null. "Grammar" and "Vocabulary" can be criteria as well as sections. */
function criterionOf(line: string, underCriteria: boolean): { name: string; max: number } | null {
  const strict = RUBRIC_RE.exec(line);
  if (strict) return { name: strict[1].replace(/^\d\s*[.)]\s*/, "").trim(), max: Number(strict[2]) };
  if (!underCriteria || /^(?:section|part)\b/i.test(line)) return null;
  const loose = LOOSE_RUBRIC_RE.exec(line);
  // "Grammar 20 points" after the writing is the next section, not a criterion.
  return loose && Number(loose[2]) >= 1 && Number(loose[2]) <= 10 ? { name: loose[1].trim(), max: Number(loose[2]) } : null;
}

const TASK_VERB_RE =
  /^(?:read|listen|write|complete|underline|circle|tick|choose|match|use|put|answer|fill|look|rewrite|correct|order|find|make|decide|label|mark|translate)\b/i;
const QUESTION_RE = /^(\d{1,2})(?:\s*[.)]\s*|\s+)(.+)$/;
const HAS_BLANK_RE = /_{3,}|\.{4,}|…{2,}/;
const BLANKS_RE = /_{3,}|\.{4,}|…{2,}/g;
const ONLY_BLANKS_RE = /^[_.…\s-]+$/;
const INLINE_ANSWER_RE = /\s+=\s+(.+)$/;
const CORRECT_RE = /\s*(?:\*|✓|✔|\(correct\))\s*$/i;
const EXAMPLE_RE = /^(?:e\.?g\.?|example|namuna)\b/i;

type Option = { key: string; text: string; correct: boolean };
type Question = { n: number; text: string; options: Option[]; answer?: string; line: number };
type Group = { instructions: string[]; questions: Question[]; options: Option[]; range?: [number, number] };
type SectionData = {
  points?: number;
  /** Reading: the passage's lines as typed, with the number of empty lines before each. */
  passage?: { text: string; gap: number }[];
  minutes?: number;
  groups: Group[];
  /** Numbered tasks seen so far ("1 Read the adverts…", "2 Read the adverts again…"). */
  tasks?: number;
  // Reading
  passageTitle?: string;
  paragraphs: string[];
  // Writing
  prompt: string[];
  minWords?: number;
  maxWords?: number;
  rubric: { name: string; max: number }[];
  writingDone?: boolean;
};

const stripQuote = (s: string) => s.replace(/^[‘’'"“”(]+|[‘’'"“”).,;:!?]+$/g, "");
const isCaps = (s: string) => /[A-Z]/.test(s) && s === s.toUpperCase() && s.length <= 80;
const nextLetter = (k: string) => String.fromCharCode(k.charCodeAt(0) + 1);

/** "A  6 pm     B  7 pm     C  8 pm" → three options. Works on the raw line (tabs and double spaces kept). */
/**
 * "A  6 pm   B  7 pm" → options. `loose` also accepts single spaces between options
 * ("A tea B coffee") as text recognition (OCR) produces; it is only tried on lines
 * that would otherwise be skipped.
 */
function splitOptions(raw: string, firstKey: string, loose = false): Option[] | null {
  const line = raw.replace(/ /g, " ").trim();
  const re = loose ? /(^|\s)\(?([A-H])(?:[.)]|(?=\s))/g : /(^|\t|\s{2,})\(?([A-H])(?:[.)]|(?=\s))/g;
  const seq: { key: string; at: number; end: number; strong: boolean }[] = [];
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const want = seq.length ? nextLetter(seq[seq.length - 1].key) : firstKey;
    if (m[2] !== want) continue;
    const after = line.slice(m.index + m[0].length);
    seq.push({
      key: m[2],
      at: m.index + m[1].length,
      end: m.index + m[0].length,
      // "A." "A)" or a tab / two spaces after the letter — not "A lot of".
      strong: /[.)]$/.test(m[0]) || /^(\t|\s{2,})/.test(after),
    });
  }
  if (!seq.length || seq[0].at !== 0) return null;
  if (seq.length === 1 && !seq[0].strong && !loose) return null;
  const out: Option[] = [];
  for (let i = 0; i < seq.length; i++) {
    let text = line.slice(seq[i].end, seq[i + 1]?.at ?? line.length).trim();
    if (!text) return null;
    const correct = CORRECT_RE.test(text);
    text = cleanLine(text.replace(CORRECT_RE, ""));
    out.push({ key: seq[i].key, text, correct });
  }
  return out;
}

/** "There's any / none in the cupboard." → prompt with ___ and the two choices. */
function slashChoice(text: string): { prompt: string; options: string[] } | null {
  const t = text.replace(/(\p{L})\/(\p{L})/gu, "$1 / $2");
  const tokens = t.split(" ").filter(Boolean);
  const i = tokens.indexOf("/");
  if (i < 1 || i >= tokens.length - 1) return null;
  const low = (s: string) => stripQuote(s).toLowerCase();
  let j = i - 1;
  while (j > 0) {
    const first = low(tokens[j]);
    const prev = low(tokens[j - 1]);
    if (first === "of" || (["lot", "few", "little", "bit", "couple"].includes(first) && ["a", "an"].includes(prev))) j--;
    else break;
  }
  let k = i + 1;
  while (k < tokens.length - 1) {
    const last = low(tokens[k]);
    const next = low(tokens[k + 1]);
    if (["a", "an", "the"].includes(last) || (last === "lot" && next === "of")) k++;
    else break;
  }
  const left = tokens.slice(j, i).join(" ");
  const right = tokens.slice(i + 1, k + 1).join(" ");
  const lead = /^[‘'"“(]+/.exec(left)?.[0] ?? "";
  const tail = /[’'"”).,;:!?]+$/.exec(right)?.[0] ?? "";
  const options = [stripQuote(left), stripQuote(right)];
  if (options.some((o) => !o)) return null;
  const prompt = [...tokens.slice(0, j), `${lead}___${tail}`, ...tokens.slice(k + 1)].join(" ");
  return { prompt, options };
}

/** "a jar □ carton □ of orange juice" → prompt "a ___ of orange juice", options jar / carton. */
function tickChoice(text: string): { prompt: string; options: Option[] } | null {
  if (!text.includes("□")) return null;
  const pieces = text.split(/□\s*([✓✔])?/);
  // pieces: [opt1, mark1, opt2, mark2, …, tail]
  const opts: Option[] = [];
  for (let i = 0; i + 1 < pieces.length; i += 2) {
    const label = (pieces[i] ?? "").trim();
    if (!label) return null;
    opts.push({ key: String.fromCharCode(65 + opts.length), text: label, correct: Boolean(pieces[i + 1]) });
  }
  if (opts.length < 2) return null;
  const tail = (pieces[pieces.length - 1] ?? "").trim();
  const article = /^(a|an|the)\s+/i.exec(opts[0].text);
  if (article) opts[0].text = opts[0].text.slice(article[0].length);
  return { prompt: [article?.[1] ?? "", "___", tail].filter(Boolean).join(" "), options: opts };
}

/** Title Case for an ALL CAPS line ("ASSIGNMENT 3 FALL SEMESTER" → "Assignment 3 Fall Semester"). */
const titleCase = (s: string) =>
  s === s.toUpperCase()
    ? s.toLowerCase().replace(/(^|\s|[-–—(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    : s;

/** The section a heading names. In Academic English every question section is the multiple-choice one. */
function sectionOf(name: string, academic: boolean): Sec | "speaking" {
  const key = name.toLowerCase();
  if (/^(?:multiple|mcq)/.test(key)) return "mcq";
  return academic && key !== "writing" && key !== "speaking" ? "mcq" : (key as Sec | "speaking");
}

/**
 * "6. The café is ___ the bank.a) next  b) between" → the question, then its options on a line of their own.
 * Only for a numbered line whose options run a), b) … after the question.
 */
function splitGluedOptions(raw: string): string[] {
  if (!/^\s*\d{1,2}\s*[.)]?\s*\S/.test(raw)) return [raw];
  const m = /(?<=[\s.?!…_”"’])\(?[aA]\)(?=\s*\S)/.exec(raw);
  if (!m) return [raw];
  const tail = raw.slice(m.index);
  if (!/\s\(?[bB]\)\s*\S/.test(tail)) return [raw];
  return [raw.slice(0, m.index).trimEnd(), tail];
}

/**
 * The reading text from its lines: a short first line is the title. Word papers often break a paragraph
 * into lines of their own; when paragraphs are kept apart by more empty lines than those, the lines are
 * joined again, and a line cut off in the middle of a sentence always goes on with the next one.
 */
function buildPassage(lines: { text: string; gap: number }[]): { title?: string; paragraphs: string[] } {
  let title: string | undefined;
  let rest = lines;
  const first = lines[0];
  if (first && lines.length > 1 && (isCaps(first.text) || (first.text.length < 70 && !/[.!?,;:]$/.test(first.text) && !GREETING_RE.test(first.text)))) {
    title = titleCase(first.text);
    rest = lines.slice(1);
  }
  const wideGaps = rest.slice(1).some((l) => l.gap >= 2);
  const paragraphs: string[] = [];
  for (const l of rest) {
    const prev = paragraphs.at(-1);
    const greeting = prev != null && prev.length < 40 && GREETING_RE.test(prev);
    const cut = prev != null && !/[.!?…"”’)]$/.test(prev);
    if (prev != null && !greeting && ((wideGaps && l.gap <= 1) || cut)) paragraphs[paragraphs.length - 1] = `${prev} ${l.text}`;
    else paragraphs.push(l.text);
  }
  return { title, paragraphs };
}

/**
 * "in the w___" gives the first letter: a student may type the whole word or only the rest of it,
 * so "wardrobe" in the key also accepts "ardrobe".
 */
function withHintLetter(prompt: string, answer: string | string[]): string | string[] {
  // "w___" or "t ___"; but "a ___" and "I ___" are words of their own.
  const m = /(?:^|[\s(“"‘'])(\p{L})( ?)___/u.exec(prompt);
  const hint = m && !(m[2] && /^[aAI]$/.test(m[1])) ? m[1] : undefined;
  if (!hint || prompt.split("___").length !== 2) return answer;
  const all = Array.isArray(answer) ? answer : [answer];
  const rest = all.filter((a) => a.length > 1 && a[0].toLowerCase() === hint.toLowerCase()).map((a) => a.slice(1));
  return rest.length ? [...all, ...rest.filter((r) => !all.includes(r))] : answer;
}

/** "a) tea  b) coffee" → "A) tea  B) coffee": many papers use small letters. */
const capitalKeys = (raw: string) => raw.replace(/(^|\s)\(?([a-h])\)(?=\s*\S)/g, (_, a: string, k: string) => `${a}${k.toUpperCase()})`);

/**
 * `format` "academic" reads an Academic English test: multiple-choice questions (the heading may be missing)
 * and a Writing section.
 */
export function parseGeneralTemplate(text: string, format: "general" | "academic" = "general"): ImportResult {
  const academic = format === "academic";
  const headingRe = academic ? ACADEMIC_HEADING_RE : SECTION_HEADING_RE;
  const keyRe = academic ? ACADEMIC_KEY_RE : KEY_SECTION_RE;
  const warnings: string[] = [];
  const rawLines: string[] = [];
  /** Empty lines before each line (Word puts one between its paragraphs). */
  const gaps: number[] = [];
  let empty = 0;
  for (const l of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!cleanLine(l)) {
      empty++;
      continue;
    }
    splitGluedOptions(l).forEach((piece, k) => {
      rawLines.push(capitalKeys(piece));
      gaps.push(k === 0 ? empty : 0);
    });
    empty = 0;
  }
  const data: Partial<Record<Sec, SectionData>> = {};
  const preamble: string[] = [];
  const key: Partial<Record<Sec, Map<number, string>>> = {};

  let section: Sec | null = null;
  let group: Group | null = null;
  let expected = 1; // next question number in the section
  let mode: "test" | "key" = "test";
  let keySection: Sec | null = null;

  const newGroup = (s: SectionData, instructions: string[], range?: [number, number]): Group => {
    const g: Group = { instructions, questions: [], options: [], range };
    s.groups.push(g);
    group = g;
    return g;
  };

  /** The next line with text is an option A, so line `i` is a question. */
  const optionsFollow = (i: number): boolean => {
    const next = rawLines.slice(i + 1).find((l) => cleanLine(l));
    return next != null && splitOptions(next, "A", true) != null;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const line = cleanLine(raw);
    const ln = i + 1;
    if (!line || line.startsWith("#") || ONLY_BLANKS_RE.test(line)) continue;

    // ---- Answer key at the end ----
    if (ANSWER_KEY_RE.test(line)) {
      mode = "key";
      // Only one section has a key, so its name may be left out.
      keySection = academic ? "mcq" : null;
      continue;
    }
    if (mode === "key") {
      let rest = line;
      const h = keyRe.exec(line);
      if (h) {
        keySection = sectionOf(h[1], academic) as Sec;
        rest = h[2];
      }
      if (!rest) continue;
      if (!keySection) {
        warnings.push(`Line ${ln}: answer key line before a section name (e.g. "Listening:") was skipped.`);
        continue;
      }
      const map = (key[keySection] ??= new Map());
      // "1 B 2 A 3 C" — several letter answers on one line.
      if (/^(?:\d{1,2}\s*[.):\-–]?\s*[A-H]\s+)+\d{1,2}\s*[.):\-–]?\s*[A-H]$/i.test(rest)) {
        for (const m of rest.matchAll(/(\d{1,2})\s*[.):\-–]?\s*([A-H])\b/gi)) map.set(Number(m[1]), m[2]);
        continue;
      }
      // "Listening and Reading: 2 points per correct answer." is about marking, not answers.
      if (/\bpoints?\b/i.test(rest)) continue;
      for (const chunk of rest.split(/\s*[,;]\s*|\t+/)) {
        const m = /^(\d{1,2})\s*[.):\-–]?\s*(.+)$/.exec(chunk.trim());
        if (m) map.set(Number(m[1]), m[2].trim());
      }
      continue;
    }

    // ---- Writing criteria, before headings: "Grammar: ___ / 5 points" is one, not the Grammar section ----
    if (section === "writing") {
      const criterion = criterionOf(line, Boolean(data.writing?.writingDone));
      if (criterion) {
        if (!/total/i.test(criterion.name)) data.writing!.rubric.push(criterion);
        continue;
      }
    }

    // ---- Section heading: "SECTION 1. LISTENING (20 points)" ----
    const heading = line.length < 80 || /^(?:section|part)\b/i.test(line) ? headingRe.exec(line) : null;
    const isHeading =
      heading != null &&
      ((line.length < 80 && !/[a-z]{2,}/i.test(heading[2].replace(HEADING_WORDS, " ").replace(/[\d\s.,:;()\-–—/]+/g, " "))) ||
        (/^(?:section|part)\b/i.test(line) && HEADING_TAIL_RE.test(heading[2])));
    if (heading && isHeading) {
      const name = sectionOf(heading[1], academic);
      if (name === "speaking") {
        warnings.push(`Line ${ln}: Speaking is not part of ${academic ? "Academic" : "General"} English tests and was skipped.`);
        section = null;
        continue;
      }
      section = name;
      if (data[section]) {
        warnings.push(`Line ${ln}: ${SECTION_NAME[section]} appears twice — the questions are added to the first one.`);
      }
      const s = (data[section] ??= { groups: [], paragraphs: [], prompt: [], rubric: [] });
      const pts = /(\d{1,3})\s*(?:points?|pts|marks?|ball)\b/i.exec(line);
      if (pts) s.points = Number(pts[1]);
      const min = minutesIn(line);
      if (min) s.minutes = min;
      group = null;
      expected = (s.groups.flatMap((g) => g.questions).at(-1)?.n ?? 0) + 1;
      continue;
    }
    // Academic papers often start with question 1 right away: a numbered line followed by an option A.
    if (!section && academic && /^1(?:\s*[.)]\s*|\s+)\S/.test(line) && optionsFollow(i)) {
      section = "mcq";
      data.mcq ??= { groups: [], paragraphs: [], prompt: [], rubric: [] };
    }
    if (!section) {
      // Exam rules and the cover page are for paper only; keep them to find the test's name.
      preamble.push(line);
      continue;
    }
    const s = data[section]!;

    // ---- Writing ----
    if (section === "writing") {
      if (MARKER_RE.test(line)) {
        s.writingDone = true;
        continue;
      }
      if (s.writingDone) continue;
      const range = /(\d{2,4})\s*(?:-|–|—|to)\s*(\d{2,4})\s*words/i.exec(line);
      const least = /at\s+least\s+(\d{2,4})\s*words/i.exec(line);
      if (range) {
        s.minWords = Number(range[1]);
        s.maxWords = Number(range[2]);
      } else if (least) s.minWords = Number(least[1]);
      s.prompt.push(line);
      continue;
    }

    // ---- "Task 1. Complete the sentences … (5 points)" ----
    const task = TASK_HEAD_RE.exec(line);
    if (task) {
      s.tasks = Number(task[1]);
      newGroup(s, stripPoints(task[2]) ? [stripPoints(task[2])] : []);
      continue;
    }

    // ---- "Questions 1-5. Listen and choose…" ----
    const qHead = GROUP_RE.exec(line);
    if (qHead) {
      const a = Number(qHead[1]);
      const b = Number(qHead[2] ?? qHead[1]);
      newGroup(s, qHead[3] ? [qHead[3]] : [], [a, b]);
      expected = a;
      continue;
    }

    const g0 = group as Group | null;
    const lastQ = g0 ? g0.questions[g0.questions.length - 1] : undefined;
    const firstKey = String.fromCharCode(65 + (lastQ ? lastQ.options.length : (g0?.options.length ?? 0)));

    // ---- Options (A B C) of the current question, or a matching list ----
    if (g0) {
      const opts = splitOptions(raw, firstKey);
      if (opts) {
        if (lastQ) lastQ.options.push(...opts);
        else g0.options.push(...opts);
        continue;
      }
    }

    // ---- Numbered line: a task heading or a question ----
    const qm = QUESTION_RE.exec(line);
    if (qm) {
      const body = qm[2];
      let n = Number(qm[1]);
      // Tasks are numbered 1, 2 … inside a section, separately from the questions.
      const taskNext = (s.tasks ?? 0) + 1;
      // "1. Choose the synonym of rapid." with options under it is a question, not a task.
      const looksLikeTask = !(academic && optionsFollow(i)) && TASK_VERB_RE.test(body) && !HAS_BLANK_RE.test(body) && !body.includes("□");
      if (looksLikeTask && n === taskNext && (n !== expected || !g0 || g0.questions.length > 0)) {
        // "1 Underline / Circle the correct word or phrase." starts a new task.
        s.tasks = taskNext;
        newGroup(s, [body]);
        continue;
      }
      const g = g0 ?? newGroup(s, []);
      // "Questions 6-10" numbered 1–5 inside the task → 6–10.
      if (g.range && n !== expected && n === g.questions.length + 1 && g.range[0] + n - 1 <= g.range[1]) {
        n = g.range[0] + n - 1;
      }
      if (n === expected) {
        let qText = body;
        let answer: string | undefined;
        const inline = INLINE_ANSWER_RE.exec(qText);
        if (inline) {
          answer = inline[1].trim();
          qText = qText.slice(0, inline.index).trim();
        }
        g.questions.push({ n, text: qText, options: [], answer, line: ln });
        expected = n + 1;
        continue;
      }
    }

    // ---- "Answer: B" under a question ----
    const ans = /^(?:answer|javob)\s*[:=]\s*(.+)$/i.exec(line);
    if (ans && lastQ) {
      lastQ.answer = ans[1].trim();
      continue;
    }

    // ---- A gap with no number: Word numbered the question itself, so it is the next one ----
    if (g0 && HAS_BLANK_RE.test(line) && !EXAMPLE_RE.test(line)) {
      g0.questions.push({ n: expected, text: line, options: [], line: ln });
      expected++;
      continue;
    }

    // ---- Any other text ----
    if (section === "reading" && !g0 && !(TASK_VERB_RE.test(line) && line.length < 120 && !s.passage?.length)) {
      // The reading text before its first task.
      (s.passage ??= []).push({ text: line, gap: gaps[i] });
      continue;
    }
    if (section === "reading" && g0 && g0.questions.length === 0 && (line.length > 90 || isCaps(line))) {
      // The reading text (after the task instruction, before the questions).
      if (isCaps(line) && !s.passageTitle && !s.paragraphs.length) s.passageTitle = titleCase(line);
      else s.paragraphs.push(line);
      continue;
    }
    if (!g0) {
      newGroup(s, [line]);
      continue;
    }
    if (g0.questions.length === 0 || EXAMPLE_RE.test(line)) {
      g0.instructions.push(line);
      continue;
    }
    // Options separated by single spaces, as text recognition (OCR) gives them.
    const looseOpts = splitOptions(raw, firstKey, true);
    if (looseOpts) {
      if (lastQ) lastQ.options.push(...looseOpts);
      else g0.options.push(...looseOpts);
      continue;
    }
    warnings.push(`Line ${ln}: "${line.slice(0, 60)}" was not understood and was skipped.`);
  }

  /* ---------- build the test ---------- */
  const content: Record<string, unknown> = { format };
  let missing = 0;

  const buildGroups = (sKey: Sec, groups: Group[]) => {
    const out: Record<string, unknown>[] = [];
    const answers = key[sKey];
    for (const g of groups) {
      if (!g.questions.length) {
        if (g.instructions.length) {
          warnings.push(`${SECTION_NAME[sKey]}: the task "${g.instructions[0].slice(0, 50)}" has no questions.`);
        }
        continue;
      }
      const instructions = g.instructions.join("\n");
      const choose = /underline|circle|choose the correct|correct (?:word|option|form)/i.test(instructions);
      // Matching: one list for all questions — before them, or after the last one.
      const withOpts = g.questions.filter((q) => q.options.length);
      const last = g.questions[g.questions.length - 1];
      const matchingList =
        sKey === "mcq"
          ? null
          : g.options.length >= 2
          ? g.options
          : withOpts.length === 1 && withOpts[0] === last && g.questions.length >= 2 && last.options.length >= 2
            ? last.options
            : null;
      if (matchingList) {
        out.push({
          type: "matching",
          instructions,
          options: matchingList.map((o) => ({ key: o.key, text: o.text })),
          questions: g.questions.map((q) => {
            const a = (answers?.get(q.n) ?? q.answer ?? "").trim().toUpperCase();
            if (!a) missing++;
            return { n: q.n, prompt: cleanLine(q.text.replace(BLANKS_RE, "")) || `Question ${q.n}`, answer: a };
          }),
        });
        continue;
      }
      // Other questions: one group per run of the same kind (choice or typed answer).
      type Built = { kind: "mcq" | "gap"; q: Record<string, unknown> };
      const built: Built[] = g.questions.map((q) => {
        const given = answers?.get(q.n) ?? q.answer;
        const tick = tickChoice(q.text);
        // "(be going to / travel)" is a hint in brackets, not a choice between two words.
        const slash = !q.options.length && !tick && choose && !/\([^)]*\/[^)]*\)/.test(q.text) ? slashChoice(q.text) : null;
        const options: Option[] = q.options.length
          ? q.options
          : tick
            ? tick.options
            : slash
              ? slash.options.map((t, k) => ({ key: String.fromCharCode(65 + k), text: t, correct: false }))
              : [];
        if (options.length >= 2) {
          let letter = options.find((o) => o.correct)?.key ?? "";
          if (given) {
            const g1 = given.trim();
            const byLetter = /^\(?([A-H])\)?$/i.exec(g1) ?? LETTER_WITH_TEXT_RE.exec(g1);
            const byText = options.find((o) => o.text.toLowerCase() === g1.toLowerCase());
            if (byLetter) letter = byLetter[1].toUpperCase();
            else if (byText) letter = byText.key;
            else warnings.push(`${SECTION_NAME[sKey]} ${q.n}: answer "${g1}" is not one of the options.`);
          }
          if (!letter) missing++;
          const prompt = (tick?.prompt ?? slash?.prompt ?? q.text).replace(BLANKS_RE, "___");
          return { kind: "mcq", q: { n: q.n, prompt, options: options.map((o) => o.text), answer: letter } };
        }
        if (sKey === "mcq") {
          warnings.push(`${SECTION_NAME[sKey]} ${q.n}: no options were found (A, B, C … under the question).`);
          return { kind: "mcq", q: { n: q.n, prompt: q.text, options: options.map((o) => o.text), answer: "" } };
        }
        if (!given) missing++;
        const prompt = q.text.replace(BLANKS_RE, "___");
        return { kind: "gap", q: { n: q.n, prompt, answer: given ? withHintLetter(prompt, splitAnswers(given)) : "" } };
      });
      let first = true;
      for (let k = 0; k < built.length; ) {
        const kind = built[k].kind;
        const run: Record<string, unknown>[] = [];
        while (k < built.length && built[k].kind === kind) run.push(built[k++].q);
        out.push({ type: kind, instructions: first ? instructions : "", questions: run });
        first = false;
      }
    }
    return out;
  };

  for (const sKey of SECTION_ORDER) {
    const s = data[sKey];
    if (!s) continue;
    const pts = s.points ?? (sKey === "mcq" ? ACADEMIC_MCQ_POINTS : undefined);
    const base = { durationMinutes: s.minutes ?? DEFAULT_MINUTES[sKey], ...(pts ? { points: pts } : {}) };
    if (sKey === "writing") {
      const prompt = s.prompt.join("\n").trim();
      if (!prompt) {
        warnings.push("Writing: no task text was found.");
        continue;
      }
      content.writing = {
        durationMinutes: base.durationMinutes,
        tasks: [{ prompt, minWords: s.minWords ?? 0, ...(s.maxWords ? { maxWords: s.maxWords } : {}) }],
        ...(s.rubric.length ? { rubric: s.rubric } : {}),
      };
      continue;
    }
    const groups = buildGroups(sKey, s.groups);
    if (!groups.length) {
      warnings.push(`${SECTION_NAME[sKey]}: no questions were found.`);
      continue;
    }
    if (sKey === "listening") {
      content.listening = { ...base, classroomMode: true, parts: [{ title: "", groups }] };
    } else if (sKey === "reading") {
      if (s.passage?.length) {
        const built = buildPassage(s.passage);
        s.passageTitle ??= built.title;
        s.paragraphs.unshift(...built.paragraphs);
      }
      if (!s.paragraphs.length) warnings.push("Reading: no reading text was found (long paragraphs before the questions).");
      content.reading = {
        ...base,
        passages: [
          {
            title: s.passageTitle ?? "Reading",
            paragraphs: s.paragraphs.length ? s.paragraphs : ["(Add the reading text here.)"],
            labelled: false,
            groups,
          },
        ],
      };
    } else {
      content[sKey] = { ...base, parts: [{ title: "", groups }] };
    }
  }

  // Paper tests usually have no answers in them: that is a job for the editor, not a mistake in the file.
  const notes =
    missing > 0
      ? [`${missing} question(s) need a correct answer — choose them under “Answer key” below (or add an ANSWER KEY to the document).`]
      : [];

  // Test name from the cover page: "ASSIGNMENT 3 … VERSION A" → "Assignment 3 Fall Semester 2026 — Version A".
  const candidates = preamble.filter((l) => l.length < 100 && !/^[*•\-–]/.test(l) && !/instruction/i.test(l));
  const nameLine =
    candidates.find((l) => /\b(assignment|midterm|mid-term|final|quiz|nazorat|ishi)\b/i.test(l)) ??
    candidates.find((l) => /\b(exam|test)\b/i.test(l));
  const version = preamble.map((l) => /version\s*([A-Z0-9])\b/i.exec(l)?.[1]).find(Boolean);
  const title = nameLine
    ? titleCase(nameLine.replace(/\s*[-–—]?\s*version\s*[A-Z0-9]\b/i, "").trim()) +
      (version ? ` — Version ${version.toUpperCase()}` : "")
    : undefined;

  return { content, warnings, notes, ...(title ? { title } : {}) };
}
