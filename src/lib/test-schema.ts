import { z } from "zod";

/**
 * Test content format. A whole test is stored as one JSON document and
 * validated with these schemas whenever a teacher saves it.
 *
 * Question numbers (`n`) are unique within a section (1–40 in a full test).
 * Answers are stored under keys like "L7" (listening Q7), "R12", "W1".
 */

const questionNumber = z.number().int().min(1).max(200);

const mcqGroup = z.object({
  type: z.literal("mcq"),
  instructions: z.string().default(""),
  questions: z
    .array(
      z.object({
        n: questionNumber,
        prompt: z.string().min(1),
        options: z.array(z.string().min(1)).min(2).max(8),
        /** Letter of the correct option: "A", "B", ... */
        answer: z.string().regex(/^[A-H]$/, "answer must be a letter A–H"),
      }),
    )
    .min(1),
});

const tfngGroup = z.object({
  type: z.enum(["tfng", "ynng"]),
  instructions: z.string().default(""),
  questions: z
    .array(
      z.object({
        n: questionNumber,
        prompt: z.string().min(1),
        answer: z.enum(["TRUE", "FALSE", "YES", "NO", "NOT GIVEN"]),
      }),
    )
    .min(1),
});

const gapGroup = z.object({
  type: z.literal("gap"),
  instructions: z.string().default(""),
  /** Optional heading shown above the questions, e.g. a form or notes title. */
  title: z.string().optional(),
  questions: z
    .array(
      z.object({
        n: questionNumber,
        /** Use "___" to mark where the input box goes. If absent, the box goes at the end. */
        prompt: z.string().min(1),
        /** Accepted answers. Matching ignores case and extra spaces. */
        answer: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
      }),
    )
    .min(1),
});

const matchingGroup = z.object({
  type: z.literal("matching"),
  instructions: z.string().default(""),
  /** Title for the option list, e.g. "List of Headings". */
  optionsTitle: z.string().optional(),
  options: z
    .array(z.object({ key: z.string().min(1).max(6), text: z.string().min(1) }))
    .min(2),
  questions: z
    .array(z.object({ n: questionNumber, prompt: z.string().min(1), answer: z.string().min(1) }))
    .min(1),
});

export const questionGroupSchema = z.discriminatedUnion("type", [
  mcqGroup,
  tfngGroup,
  gapGroup,
  matchingGroup,
]);

/** General English: what a section is worth (e.g. 20 points). IELTS tests use bands instead. */
const points = z.number().min(1).max(1000).optional();

const listeningSection = z.object({
  durationMinutes: z.number().int().min(1).max(180).default(30),
  points,
  /** One recording for the whole section. If omitted, each part's audioUrl is played in order. */
  audioUrl: z.string().optional(),
  /**
   * Classroom mode: audio is played externally by the teacher through room speakers.
   * No audio player is shown in the student's browser — only questions are displayed.
   * Useful for A1-level exams where all students listen together in one room.
   */
  classroomMode: z.boolean().default(false),
  parts: z
    .array(
      z.object({
        title: z.string().default(""),
        audioUrl: z.string().optional(),
        groups: z.array(questionGroupSchema).min(1),
      }),
    )
    .min(1)
    .max(4),
});

const readingSection = z.object({
  durationMinutes: z.number().int().min(1).max(180).default(60),
  points,
  passages: z
    .array(
      z.object({
        title: z.string().min(1),
        /** Optional line shown under the title, e.g. "You should spend about 20 minutes…". */
        subtitle: z.string().optional(),
        paragraphs: z.array(z.string().min(1)).min(1),
        /** Label paragraphs A, B, C… (needed for "matching headings"). */
        labelled: z.boolean().default(false),
        groups: z.array(questionGroupSchema).min(1),
      }),
    )
    .min(1)
    .max(3),
});

/**
 * General English: Grammar or Vocabulary — groups of questions without a passage or audio,
 * e.g. "Underline the correct word", "Write the past simple form".
 */
const questionsSection = z.object({
  durationMinutes: z.number().int().min(1).max(180).default(20),
  points,
  parts: z
    .array(
      z.object({
        title: z.string().default(""),
        groups: z.array(questionGroupSchema).min(1),
      }),
    )
    .min(1)
    .max(10),
});

/** Academic English: multiple-choice questions only. */
const mcqSection = z.object({
  durationMinutes: z.number().int().min(1).max(180).default(40),
  points,
  parts: z
    .array(z.object({ title: z.string().default(""), groups: z.array(mcqGroup).min(1) }))
    .min(1)
    .max(10),
});

const rubricCriterion = z.object({ name: z.string().min(1), max: z.number().int().min(1).max(100) });

const writingSection = z.object({
  durationMinutes: z.number().int().min(1).max(180).default(60),
  tasks: z
    .array(
      z.object({
        prompt: z.string().min(1),
        imageUrl: z.string().optional(),
        minWords: z.number().int().min(0).default(150),
        /** General English: upper word limit ("Write 70–100 words"). */
        maxWords: z.number().int().min(1).optional(),
      }),
    )
    .min(1)
    .max(2),
  /** General English: marking criteria, e.g. Task Achievement /5. The writing score is their sum. */
  rubric: z.array(rubricCriterion).min(1).max(8).optional(),
  /** General English: AI marks the writing as soon as the test is submitted; the teacher can change the marks. */
  aiGrading: z.boolean().optional(),
});

/**
 * Speaking on the computer: the candidate records an answer to each question
 * with the microphone, and a teacher listens to the recordings and gives the band.
 */
const speakingSection = z.object({
  durationMinutes: z.number().int().min(1).max(120).default(15),
  parts: z
    .array(
      z.object({
        title: z.string().default(""),
        instructions: z.string().default(""),
        /** Thinking time before recording starts (e.g. 60 for a Part 2 cue card). */
        prepSeconds: z.number().int().min(0).max(300).default(0),
        /** Recording stops automatically after this many seconds. */
        answerSeconds: z.number().int().min(10).max(600).default(60),
        questions: z.array(z.object({ n: questionNumber, prompt: z.string().min(1) })).min(1),
      }),
    )
    .min(1)
    .max(3),
});

/** Academic English: multiple choice and writing only, marked in points like General English.
 * IELTS: bands 0–9. General English (university course tests): points per section, e.g. 5 × 20 = 100.
 * Education Society (ED110): words to translate, multiple choice and two questions answered in Uzbek, in points. */
export const EXAM_FORMATS = ["ielts", "general", "academic", "education"] as const;
export type ExamFormat = (typeof EXAM_FORMATS)[number];

/** The answers a True/False or Yes/No question offers. NOT GIVEN is an IELTS answer; course tests have only two. */
export const binaryChoices = (type: "tfng" | "ynng", format: ExamFormat | undefined): string[] => [
  ...(type === "tfng" ? ["TRUE", "FALSE"] : ["YES", "NO"]),
  ...((format ?? "ielts") === "ielts" ? ["NOT GIVEN"] : []),
];

/** Formats with a fixed set of automatically marked sections (Writing may always be added). */
const ONLY: Partial<Record<ExamFormat, { sections: string[]; message: string }>> = {
  academic: { sections: ["mcq"], message: "An Academic English test has only Multiple Choice and Writing." },
  education: { sections: ["vocabulary", "mcq"], message: "An Education Society test has only Words, Test and Reflection." },
};

export const testContentSchema = z
  .object({
    format: z.enum(EXAM_FORMATS).default("ielts"),
    /**
     * One clock for the whole exam: it starts with the first section and runs on through the others. Without it each
     * section has its own time (durationMinutes).
     */
    totalMinutes: z.number().int().min(1).max(600).optional(),
    // Every section is optional: leave out the ones that are not taken on the computer.
    listening: listeningSection.optional(),
    reading: readingSection.optional(),
    grammar: questionsSection.optional(),
    vocabulary: questionsSection.optional(),
    mcq: mcqSection.optional(),
    writing: writingSection.optional(),
    speaking: speakingSection.optional(),
  })
  .superRefine((content, ctx) => {
    if (
      !content.listening &&
      !content.reading &&
      !content.grammar &&
      !content.vocabulary &&
      !content.mcq &&
      !content.writing &&
      !content.speaking
    ) {
      ctx.addIssue({ code: "custom", message: "A test needs at least one section." });
    }
    const only = ONLY[content.format];
    for (const key of ["listening", "reading", "grammar", "vocabulary", "speaking", "mcq"] as const) {
      if (content[key] && (only ? !only.sections.includes(key) : key === "mcq")) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: only?.message ?? "Only Academic English and Education Society tests have this section.",
        });
      }
    }
    if (content.speaking) {
      const seen = new Set<number>();
      for (const q of content.speaking.parts.flatMap((p) => p.questions)) {
        if (seen.has(q.n)) {
          ctx.addIssue({
            code: "custom",
            path: ["speaking"],
            message: `Question number ${q.n} is used more than once in speaking.`,
          });
        }
        seen.add(q.n);
      }
    }
    const checkNumbers = (
      name: QuestionSectionKey,
      groupsList: { groups: QuestionGroup[] }[] | undefined,
    ) => {
      if (!groupsList) return;
      const seen = new Set<number>();
      for (const { groups } of groupsList) {
        for (const g of groups) {
          for (const q of g.questions) {
            if (seen.has(q.n)) {
              ctx.addIssue({
                code: "custom",
                path: [name],
                message: `Question number ${q.n} is used more than once in ${name}.`,
              });
            }
            seen.add(q.n);
          }
          if (g.type === "matching") {
            const keys = new Set(g.options.map((o) => o.key));
            for (const q of g.questions) {
              // An empty answer is already reported as missing.
              if (q.answer && !keys.has(q.answer)) {
                ctx.addIssue({
                  code: "custom",
                  path: [name],
                  message: `${name} Q${q.n}: answer "${q.answer}" is not one of the option keys.`,
                });
              }
            }
          }
          if ((g.type === "tfng" || g.type === "ynng") && content.format !== "ielts") {
            for (const q of g.questions) {
              if (q.answer === "NOT GIVEN") {
                ctx.addIssue({
                  code: "custom",
                  path: [name],
                  message: `${name} Q${q.n}: NOT GIVEN is only an IELTS answer. Choose ${g.type === "tfng" ? "TRUE or FALSE" : "YES or NO"}.`,
                });
              }
            }
          }
          if (g.type === "mcq") {
            for (const q of g.questions) {
              const idx = q.answer.charCodeAt(0) - 65;
              if (idx >= q.options.length) {
                ctx.addIssue({
                  code: "custom",
                  path: [name],
                  message: `${name} Q${q.n}: answer ${q.answer} but only ${q.options.length} options.`,
                });
              }
            }
          }
        }
      }
    };
    checkNumbers("listening", content.listening?.parts);
    checkNumbers("reading", content.reading?.passages);
    checkNumbers("grammar", content.grammar?.parts);
    checkNumbers("vocabulary", content.vocabulary?.parts);
    checkNumbers("mcq", content.mcq?.parts);
  });

/** Sections made of question groups, marked automatically. */
export const QUESTION_SECTIONS = ["listening", "reading", "grammar", "vocabulary", "mcq"] as const;
export type QuestionSectionKey = (typeof QUESTION_SECTIONS)[number];

export type TestContent = z.infer<typeof testContentSchema>;
export type QuestionGroup = z.infer<typeof questionGroupSchema>;
export type ListeningSection = NonNullable<TestContent["listening"]>;
export type ReadingSection = NonNullable<TestContent["reading"]>;
export type WritingSection = NonNullable<TestContent["writing"]>;
export type SpeakingSection = NonNullable<TestContent["speaking"]>;
export type QuestionsSection = NonNullable<TestContent["grammar"]>;

/** Question groups of a listening / reading / grammar / vocabulary section (null if the test has none). */
export function groupsOf(content: TestContent, section: QuestionSectionKey): QuestionGroup[] | null {
  switch (section) {
    case "listening":
      return content.listening ? content.listening.parts.flatMap((p) => p.groups) : null;
    case "reading":
      return content.reading ? content.reading.passages.flatMap((p) => p.groups) : null;
    case "grammar":
    case "vocabulary":
    case "mcq": {
      const s = content[section];
      return s ? s.parts.flatMap((p) => p.groups) : null;
    }
  }
}

const TIMED = ["listening", "reading", "grammar", "vocabulary", "mcq", "writing", "speaking"] as const;

/** How long the whole exam lasts: its one clock, or the sections' own times together. */
export function examMinutes(content: TestContent): number {
  return content.totalMinutes ?? TIMED.reduce((sum, s) => sum + (content[s]?.durationMinutes ?? 0), 0);
}

/** Question numbers of the speaking section (empty if the test has none). */
export function speakingNumbers(content: TestContent): number[] {
  return content.speaking ? content.speaking.parts.flatMap((p) => p.questions.map((q) => q.n)) : [];
}

/* ------------------------------------------------------------------ */
/* Public (answer-free) versions sent to the student's browser.        */
/* ------------------------------------------------------------------ */

type StripAnswer<Q> = Q extends unknown ? Omit<Q, "answer"> : never;
type PublicGroupOf<G> = G extends { questions: (infer Q)[] }
  ? Omit<G, "questions"> & { questions: StripAnswer<Q>[] }
  : never;
export type PublicGroup = PublicGroupOf<QuestionGroup>;

export function stripAnswers(groups: QuestionGroup[]): PublicGroup[] {
  return groups.map(
    (g) =>
      ({
        ...g,
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        questions: g.questions.map(({ answer, ...rest }) => rest),
      }) as PublicGroup,
  );
}

export function questionNumbers(groups: { questions: { n: number }[] }[]): number[] {
  return groups.flatMap((g) => g.questions.map((q) => q.n));
}

export function countQuestions(content: TestContent) {
  return {
    listening: content.listening
      ? content.listening.parts.reduce((s, p) => s + questionNumbers(p.groups).length, 0)
      : 0,
    reading: content.reading
      ? content.reading.passages.reduce((s, p) => s + questionNumbers(p.groups).length, 0)
      : 0,
    grammar: questionNumbers(groupsOf(content, "grammar") ?? []).length,
    vocabulary: questionNumbers(groupsOf(content, "vocabulary") ?? []).length,
    mcq: questionNumbers(groupsOf(content, "mcq") ?? []).length,
    writing: content.writing ? content.writing.tasks.length : 0,
    speaking: speakingNumbers(content).length,
  };
}
