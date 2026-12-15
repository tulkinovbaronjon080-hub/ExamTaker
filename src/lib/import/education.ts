/**
 * Reads an "Education Society" final exam (course ED110) from the text of a Word file:
 *
 *   1-qism A. So‘zlar tarjimasi (20 ball)  |  Part 1A. Translation (20 points)
 *   1. community   3. value …                           ← in a table, so the numbers may come in any order
 *   1-qism B. Test: to‘g‘ri javobni tanlang (20 ball)
 *   1. Question …   A) …   B) …
 *   JAVOBLAR VARAQASI  |  ANSWER SHEET                  ← the empty boxes are skipped, Part 2 is read
 *   2-qism. 1-savol (30 ball)
 *   JAVOBLAR KALITI                                     ← optional; the teacher may fill it in in the editor
 */
import { cleanLine, type ImportResult, minutesIn, splitAnswers } from "./template";

/** Straight, curly and Uzbek apostrophes: o', o’, o‘, oʻ. */
const APOSTROPHE = "['‘’`´ʻʼ]?";
const PART_RE = new RegExp(`^(?:(\\d)\\s*[-–]?\\s*(?:qism|bo${APOSTROPHE}lim)|(?:part|section)\\s*(\\d))(?![\\p{L}\\d])`, "iu");
const WORDS_RE = new RegExp(`so${APOSTROPHE}zlar|tarjima|\\bwords?\\b|translat|vocabular`, "iu");
const MCQ_RE = /\btest\b|\bmcq\b|multiple[\s-]*choice/i;
const KEY_RE = new RegExp(`^(?:answer\\s*key|(?:to${APOSTROPHE}g${APOSTROPHE}ri\\s+)?javoblar(?:\\s+kaliti)?)\\s*:?\\s*(?:[|/].*)?$`, "iu");
const SHEET_RE = /^(?:javoblar\s+varaqasi|answer\s+sheet)(?!\p{L})/iu;
/** "1-savol (30 ball)", "Question 1 (30 points)". */
const QUESTION_RE = /(?:^|[^\p{L}\d])(?:(\d)\s*[-–]?\s*savol|question\s*(\d))(?!\p{L})/iu;
/** "1-savol ___ / 30": the box for the marker. */
const SCORE_RE = /_{2,}\s*\/\s*\d/;
const POINTS_RE = /(\d{1,3})\s*(?:ball|points?|pts|marks?)(?!\p{L})/iu;
const CORRECT_RE = /\s*(?:\*|✓|✔|\(correct\))\s*$/i;
const ONLY_BLANKS_RE = /^[_.…\s|-]+$/;

const DEFAULTS = {
  vocabulary: { points: 20, durationMinutes: 10 },
  mcq: { points: 20, durationMinutes: 15 },
  writing: { points: 30, durationMinutes: 60 },
};

type Part = keyof typeof DEFAULTS;
type Question = { n: number; text: string; options: string[]; answer: string };
type Task = { n: number; points?: number; lines: string[] };

export const EDUCATION_TEMPLATE_NOTES = [
  "# SHABLONDAN FOYDALANISH — # bilan boshlangan qatorlar izoh, ular o‘qilmaydi. O‘chirib tashlashingiz mumkin.",
  "# 1. Test uch qismdan iborat: 1-qism A (so‘zlar tarjimasi), 1-qism B (test) va 2-qism (refleksiya savollari). Ball va daqiqani sarlavhada yozing.",
  "# 2. So‘z va savollarni o‘zingiz raqamlang (1, 2, 3 …). Test variantlari savol ostida: A) B) C) D).",
  "# 3. 2-qismda har savol “2-qism. 1-savol (30 ball)” kabi sarlavha bilan boshlanadi.",
  "# 4. Oxirida JAVOBLAR KALITI. So‘zning bir nechta to‘g‘ri tarjimasi bo‘lsa, / bilan ajrating. Kalitni saytda ham kiritish mumkin.",
];

/** The same test as SAMPLE_EDUCATION, as a teacher would type it. */
export const EDUCATION_TEMPLATE_SAMPLE = `TA’LIM VA JAMIYAT — NAMUNA

1-qism A. So‘zlar tarjimasi (20 ball, 10 daqiqa)
1. teacher
2. knowledge
3. family
4. society

1-qism B. Test: to‘g‘ri javobni tanlang (20 ball, 15 daqiqa)
1. Maktabda davlat dasturi asosida o‘qib, attestat olish ta’limning qaysi turi?
A) Formal ta’lim
B) Informal ta’lim
C) Mustaqil ta’lim
D) Oilaviy ta’lim
2. O‘quvchi darsda xato javob berdi. O‘qituvchi uchun eng to‘g‘ri yo‘l qaysi?
A) Uni sinf oldida tanqid qilish
B) Javobni e’tiborsiz qoldirish
C) Yo‘naltiruvchi savol bilan to‘g‘ri javobga olib kelish
D) Darhol past baho qo‘yish

2-qism. Refleksiya (60 ball, 60 daqiqa)
Javobni 3 qadamda yozing: vaziyat, tahlil (kurs tushunchasi + olim, tadqiqot yoki qonun), xulosa.
2-qism. 1-savol (30 ball)
Sizga kuchli ta’sir qilgan o‘qituvchini eslang. U darsni qanday olib borar edi? Uning qaysi usulini o‘z darsingizda qo‘llaysiz?
2-qism. 2-savol (30 ball)
Maktabda kutubxonaga hech kim bormay qo‘ydi. Buning sabablari nimada? O‘quvchilarni kitobga qaytarish uchun ikki chora taklif qiling va asoslang.

JAVOBLAR KALITI
So‘zlar: 1 o‘qituvchi / muallim / ustoz, 2 bilim, 3 oila, 4 jamiyat
Test: 1 A, 2 C
`;

/** "A)  one    B)  two" → its options; null when the line has none. */
function optionsIn(raw: string): { text: string; correct: boolean }[] | null {
  const line = raw.trim();
  if (!/^\(?[A-H]\s*[).]\s*\S/.test(line)) return null;
  return line.split(/(?:\t|\s{2,})(?=\(?[A-H]\s*[).])/).map((part) => {
    const text = cleanLine(part.replace(/^\(?[A-H]\s*[).]\s*/, ""));
    return { text: text.replace(CORRECT_RE, ""), correct: CORRECT_RE.test(text) };
  });
}

export function parseEducationTest(text: string): ImportResult {
  const warnings: string[] = [];
  const notes: string[] = [];
  const head: Partial<Record<Part, { points?: number; minutes?: number }>> = {};
  const words: Question[] = [];
  const tests: Question[] = [];
  const tasks: Task[] = [];
  /** Said once for the whole of Part 2 ("Write the answer in 3 steps …"). */
  const shared: string[] = [];
  const key: Record<"vocabulary" | "mcq", Map<number, string>> = { vocabulary: new Map(), mcq: new Map() };
  const preamble: string[] = [];
  /** "20 ball · 10 daqiqa" on the cover, one per part in order, then the whole exam. */
  const cover: number[] = [];

  let part: Part | null = null;
  let mode: "test" | "sheet" | "key" = "test";
  let begun = false;
  let pending: number | null = null;
  let keyPart: "vocabulary" | "mcq" | null = null;

  for (const [i, raw] of text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split("\n").entries()) {
    const line = cleanLine(raw);
    const skipped = () => warnings.push(`Line ${i + 1}: "${line.slice(0, 60)}" was not understood and was skipped.`);
    if (!line || line.startsWith("#") || ONLY_BLANKS_RE.test(line)) continue;

    if (KEY_RE.test(line) && begun) {
      mode = "key";
      continue;
    }
    if (mode === "key") {
      const m = /^([^:]{2,40}):\s*(.*)$/.exec(line);
      const name = m?.[1] ?? line;
      const named = MCQ_RE.test(name) || /^1?\s*B$/i.test(name) ? "mcq" : WORDS_RE.test(name) || /^1?\s*A$/i.test(name) ? "vocabulary" : null;
      if (named) keyPart = named;
      const rest = named ? (m?.[2] ?? "") : line;
      // "1 B 2 D 3 A": letters only, without commas.
      const letters = [...rest.matchAll(/(\d{1,2})\s*[.):\-–]?\s*([A-H])(?![\p{L}'‘’])/giu)];
      if (keyPart !== "vocabulary" && letters.length && !rest.replace(/(\d{1,2})\s*[.):\-–]?\s*([A-H])(?![\p{L}'‘’])/giu, "").replace(/[,;.\s]/g, "")) {
        for (const l of letters) key.mcq.set(Number(l[1]), l[2].toUpperCase());
        continue;
      }
      for (const chunk of rest.split(/\s*[,;]\s*|\t+/).filter(Boolean)) {
        const c = /^(\d{1,2})\s*[.):\-–]?\s*(.+)$/.exec(chunk.trim());
        if (c) key[keyPart ?? "vocabulary"].set(Number(c[1]), c[2].trim());
        else skipped();
      }
      continue;
    }

    if (SHEET_RE.test(line)) {
      mode = "sheet";
      part = null;
      continue;
    }
    if (SCORE_RE.test(line)) {
      part = null;
      continue;
    }

    /* ---------- headings ---------- */
    const heading = line.length < 160 ? PART_RE.exec(line) : null;
    if (heading) {
      const number = Number(heading[1] ?? heading[2]);
      const next: Part | null = number >= 2 || QUESTION_RE.test(line) ? "writing" : WORDS_RE.test(line) ? "vocabulary" : MCQ_RE.test(line) ? "mcq" : null;
      if (next) {
        begun = true;
        pending = null;
        // The answer sheet repeats the names of Part 1 above its empty boxes.
        part = mode === "sheet" && next !== "writing" ? null : next;
        if (!part) continue;
        const points = Number(POINTS_RE.exec(line)?.[1] ?? 0) || undefined;
        const minutes = minutesIn(line) ?? undefined;
        const h = (head[part] ??= {});
        h.minutes ??= minutes;
        const q = part === "writing" ? QUESTION_RE.exec(line) : null;
        if (q) tasks.push({ n: Number(q[1] ?? q[2]), points, lines: [] });
        else h.points ??= points;
        continue;
      }
    }
    if (!begun) {
      preamble.push(line);
      const minutes = POINTS_RE.test(line) ? minutesIn(line) : null;
      if (minutes) cover.push(minutes);
      continue;
    }
    if (!part) continue;

    /* ---------- Part 2: questions answered with a text ---------- */
    if (part === "writing") {
      const q = line.length < 60 ? QUESTION_RE.exec(line) : null;
      if (q && q.index === 0) {
        tasks.push({ n: Number(q[1] ?? q[2]), points: Number(POINTS_RE.exec(line)?.[1] ?? 0) || undefined, lines: [] });
        continue;
      }
      const task = tasks.at(-1);
      const said = line.split(/\s+\|\s+/).join("\n");
      // Above the first question, or the first lines under it when they tell how to answer.
      if (!task || (tasks.length === 1 && !task.lines.length && /^(?:javob(?:ni|ingizni)?|answer|write)(?!\p{L})/iu.test(line))) shared.push(said);
      else task.lines.push(said);
      continue;
    }

    /* ---------- Part 1A: words to translate ---------- */
    if (part === "vocabulary") {
      for (const cell of raw.split(/\t+|\s{2,}(?=\d{1,2}\s*[.)])/)) {
        const c = cleanLine(cell);
        if (!c) continue;
        const m = /^(\d{1,2})\s*[.)]?\s*(.*)$/.exec(c);
        const n: number | null = m ? Number(m[1]) : pending;
        const word = m ? m[2] : c;
        if (m && !word) {
          pending = n;
          continue;
        }
        if (n == null) continue; // an instruction above the list
        const [prompt, ...answer] = word.split(/\s+=\s+/);
        words.push({ n, text: prompt.trim(), options: [], answer: answer.join(" ").trim() });
        pending = null;
      }
      continue;
    }

    /* ---------- Part 1B: multiple choice ---------- */
    const last = tests.at(-1);
    const options = optionsIn(raw);
    if (options && last) {
      for (const o of options) {
        last.options.push(o.text);
        if (o.correct) last.answer = String.fromCharCode(64 + last.options.length);
      }
      continue;
    }
    const q = /^(\d{1,2})\s*[.)]\s*(.+)$/.exec(line);
    if (q && Number(q[1]) === (last?.n ?? 0) + 1) tests.push({ n: Number(q[1]), text: q[2], options: [], answer: "" });
    else if (last && !last.options.length) last.text += `\n${line}`;
    else if (last) skipped();
  }

  /* ---------- build the test ---------- */
  const minutes = { vocabulary: cover[0], mcq: cover[1], writing: cover[2] };
  const base = (p: Part) => ({ durationMinutes: head[p]?.minutes ?? minutes[p] ?? DEFAULTS[p].durationMinutes });
  const content: Record<string, unknown> = { format: "education", ...(cover[3] ? { totalMinutes: cover[3] } : {}) };
  let missing = 0;

  if (words.length) {
    const questions = words
      .sort((a, b) => a.n - b.n)
      .map((w) => {
        const answer = key.vocabulary.get(w.n) ?? w.answer;
        if (!answer) missing++;
        return { n: w.n, prompt: w.text, answer: answer ? splitAnswers(answer) : "" };
      });
    content.vocabulary = {
      ...base("vocabulary"),
      points: head.vocabulary?.points ?? DEFAULTS.vocabulary.points,
      parts: [{ title: "", groups: [{ type: "gap", instructions: "So‘zlarni o‘zbek tiliga tarjima qiling.", questions }] }],
    };
  } else warnings.push("Part 1A: no words were found (1. community …).");

  if (tests.length) {
    const questions = tests.map((q) => {
      const answer = key.mcq.get(q.n)?.toUpperCase() ?? q.answer;
      if (!answer) missing++;
      if (q.options.length < 2) warnings.push(`Part 1B, question ${q.n}: no options were found (A, B, C … under the question).`);
      return { n: q.n, prompt: q.text, options: q.options, answer };
    });
    content.mcq = {
      ...base("mcq"),
      points: head.mcq?.points ?? DEFAULTS.mcq.points,
      parts: [{ title: "", groups: [{ type: "mcq", instructions: "To‘g‘ri javobni tanlang.", questions }] }],
    };
  } else warnings.push("Part 1B: no multiple-choice questions were found.");

  const asked = tasks.filter((t) => t.lines.length).sort((a, b) => a.n - b.n);
  if (asked.length) {
    if (asked.length > 2) warnings.push("Part 2: only the first two questions were read.");
    const used = asked.slice(0, 2);
    const each = head.writing?.points ? Math.round(head.writing.points / used.length) : DEFAULTS.writing.points;
    content.writing = {
      ...base("writing"),
      tasks: used.map((t) => ({ prompt: [...shared, ...(shared.length ? [""] : []), ...t.lines].join("\n"), minWords: 0 })),
      rubric: used.map((t, i) => ({ name: `${i + 1}-savol`, max: t.points ?? each })),
    };
  } else warnings.push("Part 2: no questions were found (2-qism. 1-savol …).");

  if (missing > 0) {
    notes.push(`${missing} question(s) need a correct answer — fill them in under “Answer key” below (or add JAVOBLAR KALITI to the document).`);
  }

  // "ED110. TA’LIM, JAMIYAT VA MADANIYAT • A-variant | Variant A" → without the English half.
  const name = preamble.find((l) => l.length < 120 && /variant/i.test(l)) ?? preamble.find((l) => l.length < 80 && /nazorat|imtihon|namuna|exam|test/i.test(l));
  const title = name?.split(/\s+\|\s+/)[0].replace(/\s*•\s*/g, " — ").trim();
  return { content, warnings, notes, title: title || undefined };
}
