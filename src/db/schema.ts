import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { TestContent } from "@/lib/test-schema";

export const ROLES = ["admin", "teacher", "student"] as const;
export type Role = (typeof ROLES)[number];

/**
 * Exam order. A test only contains the sections taken on the computer.
 * Grammar and Vocabulary exist in General English tests only.
 */
export const SECTIONS = ["listening", "reading", "grammar", "vocabulary", "writing", "speaking"] as const;
export type SectionKey = (typeof SECTIONS)[number];

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /**
   * How the user signs in: an email for staff, the student ID for students (see lib/students.ts).
   * The database column is still called "email", so no migration was needed.
   */
  login: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ROLES }).notNull().default("student"),
  // Set when someone else chose the password (demo seed, admin create/reset):
  // the user must pick their own before using the site.
  // Nullable on purpose (null = false): adding it to an existing database is then a plain
  // ADD COLUMN, with no table rebuild.
  mustChangePassword: integer("must_change_password", { mode: "boolean" }).default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tests = sqliteTable("tests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  content: text("content", { mode: "json" }).$type<TestContent>().notNull(),
  published: integer("published", { mode: "boolean" }).notNull().default(false),
  // Whether students see correct answers on their result page.
  showAnswers: integer("show_answers", { mode: "boolean" }).notNull().default(true),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type CriteriaScores = { ta: number; cc: number; lr: number; gra: number };
export type AttemptFeedback = {
  task1?: CriteriaScores;
  task2?: CriteriaScores;
  writingComment?: string;
  speakingComment?: string;
  /** General English: points earned per section ({ listening: 18, grammar: 14, writing: 15 … }). */
  points?: Partial<Record<SectionKey, number>>;
  /** General English: the teacher's score for each writing criterion, in rubric order. */
  writingRubric?: number[];
  /** General English: total points, once every section is marked. */
  total?: number;
  /** General English: the most points the test can give. */
  max?: number;
};

export const ATTEMPT_STATUSES = ["in_progress", "submitted", "graded"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const attempts = sqliteTable("attempts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  testId: integer("test_id")
    .notNull()
    .references(() => tests.id, { onDelete: "cascade" }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  status: text("status", { enum: ATTEMPT_STATUSES }).notNull().default("in_progress"),
  // Section currently being taken; null once every section is finished.
  currentSection: text("current_section", { enum: SECTIONS }),
  // When the current section's clock started. Null = intro screen not yet confirmed.
  sectionStartedAt: integer("section_started_at", { mode: "timestamp_ms" }),
  // Answers keyed "L1".."L40", "R1".."R40", "G1".., "V1".., "W1", "W2", and "S1".. (speaking recording file names).
  answers: text("answers", { mode: "json" })
    .$type<Record<string, string>>()
    .notNull()
    .$defaultFn(() => ({})),
  listeningRaw: integer("listening_raw"),
  listeningTotal: integer("listening_total"),
  listeningBand: real("listening_band"),
  readingRaw: integer("reading_raw"),
  readingTotal: integer("reading_total"),
  readingBand: real("reading_band"),
  writingBand: real("writing_band"),
  speakingBand: real("speaking_band"),
  overallBand: real("overall_band"),
  feedback: text("feedback", { mode: "json" })
    .$type<AttemptFeedback>()
    .notNull()
    .$defaultFn(() => ({})),
  startedAt: integer("started_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }),
  gradedBy: integer("graded_by").references(() => users.id, { onDelete: "set null" }),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
});

export type User = typeof users.$inferSelect;
export type Test = typeof tests.$inferSelect;
export type Attempt = typeof attempts.$inferSelect;
