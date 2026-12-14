import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { CameraWarnings } from "@/lib/camera-watch";
import type { TestContent } from "@/lib/test-schema";

export const ROLES = ["admin", "teacher", "student"] as const;
export type Role = (typeof ROLES)[number];

/**
 * Exam order. A test only contains the sections taken on the computer.
 * Grammar and Vocabulary exist in General English tests only.
 */
export const SECTIONS = ["listening", "reading", "grammar", "vocabulary", "mcq", "writing", "speaking"] as const;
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
  /** Students: their group ("101", "AT-21"…), used to choose who sees a test and to filter results. */
  groupName: text("group_name"),
  /** Teachers: the subjects whose tests and submissions they see (null or empty = all). Set by an admin. */
  subjects: text("subjects", { mode: "json" }).$type<string[]>(),
  /**
   * Students: the one browser session that may use the account. Signing in elsewhere replaces it,
   * so the same account cannot be open on two computers during an exam.
   */
  sessionId: text("session_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Failed sign-ins per login, so passwords cannot be guessed endlessly. Cleared on success. */
export const loginFailures = sqliteTable("login_failures", {
  login: text("login").primaryKey(),
  count: integer("count").notNull().default(0),
  firstAt: integer("first_at", { mode: "timestamp_ms" }).notNull(),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
});

export const tests = sqliteTable("tests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  /** "General English", "Academic English"… Keeps the lists apart and decides which teachers see the test. */
  subject: text("subject"),
  description: text("description").notNull().default(""),
  content: text("content", { mode: "json" }).$type<TestContent>().notNull(),
  published: integer("published", { mode: "boolean" }).notNull().default(false),
  // Whether students see correct answers on their result page.
  showAnswers: integer("show_answers", { mode: "boolean" }).notNull().default(true),
  /** How many times a student may take the test (null = no limit). */
  maxAttempts: integer("max_attempts"),
  /** Students can start the test only between these times (null = no limit on that side). */
  opensAt: integer("opens_at", { mode: "timestamp_ms" }),
  closesAt: integer("closes_at", { mode: "timestamp_ms" }),
  /** Code the teacher gives out in the room; needed to start (null = none). */
  accessCode: text("access_code"),
  /** Only students of these groups see the test (null or empty = every student). */
  groups: text("groups", { mode: "json" }).$type<string[]>(),
  /** Multiple-choice options appear in a different order for each student. */
  shuffleOptions: integer("shuffle_options", { mode: "boolean" }),
  /** Grammar, Vocabulary and Multiple Choice questions come in a different order for each student (null = no). */
  shuffleQuestions: integer("shuffle_questions", { mode: "boolean" }),
  /** Students must take a photo of themselves with the camera before the first section (null = no). */
  requirePhoto: integer("require_photo", { mode: "boolean" }),
  /** With requirePhoto: the camera stays on and warns a student who looks away, has a phone, … (null = no). */
  cameraWatch: integer("camera_watch", { mode: "boolean" }),
  /** In the bin since then: hidden everywhere with its submissions, until it is restored or an admin deletes it. */
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type CriteriaScores = { ta: number; cc: number; lr: number; gra: number };
/**
 * AI marking of General English writing. at: when the run started ("running"), when to try again
 * ("retry") or when it ended. Removed when a teacher saves their own marks.
 */
export type AiMarking = {
  status: "running" | "retry" | "done" | "failed";
  at: number;
  tries: number;
  /** A teacher pressed "Check with AI" for this writing (works even when the test has AI marking off). */
  asked?: boolean;
};
export type AttemptFeedback = {
  task1?: CriteriaScores;
  task2?: CriteriaScores;
  writingComment?: string;
  speakingComment?: string;
  /** General English: points earned per section ({ listening: 18, grammar: 14, writing: 15 … }). */
  points?: Partial<Record<SectionKey, number>>;
  /** General English: the teacher's score for each writing criterion, in rubric order. */
  writingRubric?: number[];
  /** The criteria those scores were given for: the test's criteria may have changed since. */
  writingCriteria?: { name: string; max: number }[];
  /** General English: total points, once every section is marked. */
  total?: number;
  /** General English: the most points the test can give. */
  max?: number;
  ai?: AiMarking;
  /** A second AI check asked for by a teacher. The marks above stay until it has finished. */
  aiAgain?: AiMarking;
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
  /** The test shuffled its questions when this attempt began (see lib/question-order.ts); fixed for good, like the results. */
  shuffleQuestions: integer("shuffle_questions", { mode: "boolean" }),
  /** Times the student left the exam page (another tab or program) while a section was running. */
  leftCount: integer("left_count"),
  /** Warnings the camera check gave the student, by kind (see lib/camera-watch.ts). */
  cameraWarnings: text("camera_warnings", { mode: "json" }).$type<CameraWarnings>(),
  /** Last time the student's browser saved answers or reported in (live monitoring). */
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
  /** A teacher allowed another try: this attempt no longer counts towards the test's limit. */
  retakeAllowed: integer("retake_allowed", { mode: "boolean" }),
  /** The result was sent to the student's email: when, and the result it said (it may have changed since). */
  emailed: text("emailed", { mode: "json" }).$type<{ at: number; result: number | null }>(),
});

/**
 * The photo a student takes before the exam, as a base64 JPEG. In the database, not in Blob storage: that store
 * is public and these are people's faces. Its own table, so lists of attempts do not load the pictures.
 */
export const attemptPhotos = sqliteTable("attempt_photos", {
  attemptId: integer("attempt_id")
    .primaryKey()
    .references(() => attempts.id, { onDelete: "cascade" }),
  jpeg: text("jpeg").notNull(),
  takenAt: integer("taken_at", { mode: "timestamp_ms" }).notNull(),
});

export type User = typeof users.$inferSelect;
export type LoginFailure = typeof loginFailures.$inferSelect;
export type Test = typeof tests.$inferSelect;
export type Attempt = typeof attempts.$inferSelect;
