# English Exam Platform

Computer-delivered English exams for university students: IELTS-style mock tests
and General English course tests. Students take timed
Listening, Reading and Writing sections in an interface modelled on the real
computer-delivered test. Listening and Reading are marked automatically;
teachers grade Writing (four criteria) and enter a Speaking band.

## Quick start

```bash
npm install
npm run setup      # creates data/ielts.db and seeds demo users + a sample test
npm run dev        # http://localhost:3000
```

Create `.env.local` with a random `AUTH_SECRET` (at least 32 characters) before
running in production:

```
AUTH_SECRET=<random 64-char hex>
DATABASE_URL=file:./data/ielts.db
```

Demo accounts (created by `npm run db:seed`):

| Role    | Email               | Password   |
| ------- | ------------------- | ---------- |
| Admin   | admin@ielts.local   | admin123   |
| Teacher | teacher@ielts.local | teacher123 |
| Student | student@ielts.local | student123 |

### Passwords

The demo passwords are public, so each demo account **must choose its own
password at first sign-in** (`/account/password`). To seed with your own
passwords instead, set them before `npm run db:seed` (at least 8 characters):

```
SEED_ADMIN_PASSWORD=…
SEED_TEACHER_PASSWORD=…
SEED_STUDENT_PASSWORD=…
```

When staff create an account or reset a password, the user is asked to choose
their own password at next sign-in (the box can be unticked when creating an
account). The users list marks accounts that still have a temporary password.
Anyone can change their password from the **Password** link in the header.

### Students: sign in with the student ID

Students sign in with their **student ID** (staff sign in with their email). IDs
are not case-sensitive and spaces are ignored (`u22 10345` = `U2210345`).

To add a whole group, open **Users → Add students from a list** and paste one
student per line, the ID and the full name: copy the two columns straight from
Excel, or type `2210345, Aliyev Vali`. A row-number column and a header row are
ignored; surname and first name in separate columns are joined. Each student's
first password is their **student ID**, and they must choose their own at first
sign-in. Students who already have an account are left unchanged, and the form
lists any line it could not read.

Or type a **Password for everyone** (6+ characters) above the list. Untick
*Students must choose their own password at first sign-in* to let them keep it:
they go straight to their tests, and a student who was not asked to change the
password cannot change it (staff can still reset it). Note that a password shared
by everyone protects little: anyone who knows a classmate's ID can sign in as them.

To add one student, use **Add a user** with the student ID and leave the password
empty (or type one).

**Groups.** Type a group (e.g. `101`) above the list and everyone in it joins that
group; students who already have an account move to it. Change one student's
group with **Group** in the users table, and filter the table by group. Tests can
be limited to some groups, and results, statistics and the live view can be
filtered by group.

**Wrong passwords.** After 5 wrong passwords in 15 minutes a login is locked for
15 minutes (the users table marks it). Resetting the password unlocks it at once.

### Language

The staff panel, dashboards and results are available in **O‘zbekcha, Русский
and English**. The language follows the browser, and can be changed with the
switcher in the header or on the sign-in page (remembered in a `lang` cookie).
The exam screens themselves stay in English like the real test; when the
interface is in Uzbek or Russian, the instructions screen adds a short help note
in that language. Texts live in `src/i18n/en.ts` (the source), `uz.ts` and
`ru.ts`; TypeScript and `tests/i18n.test.ts` check that every key and
`{placeholder}` is present in all three.

## Deploy to Vercel

The app runs on Vercel with a hosted database and file storage:

1. Import the GitHub repository in Vercel (**Add New → Project**).
2. In the project's **Storage** tab, add **Turso** (database) and **Blob** (audio,
   images and recordings) and connect both to the project. They set
   `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` and `BLOB_READ_WRITE_TOKEN`.
3. Under **Settings → Environment Variables** add `AUTH_SECRET` (64 random
   characters) and `SEED_ADMIN_PASSWORD` (the first admin's password, 8+ characters;
   optionally `SEED_TEACHER_PASSWORD` too).
4. Deploy. Each build runs `npm run vercel-build`: it applies the SQL migrations in
   `drizzle/`, creates the admin account (`admin@ielts.local`) and builds the app.

Notes: demo accounts with public passwords are never created on a hosted
database. Vercel accepts at most 4.5 MB per request, so on Vercel the editor
uploads files straight from the browser to Blob storage: audio and images up to
100 MB, Word/PDF files for import up to 20 MB (the importer reads the copy and
deletes it). Speaking recordings are 64 kbps, about 2.4 MB for 5 minutes. After changing
`src/db/schema.ts`, run `npx drizzle-kit generate` and commit the new migration.
`npm run backup` is for the local SQLite setup; Turso keeps its own backups.

## Exam types

- **IELTS**: Listening, Reading, Writing, Speaking; bands 0–9.
- **General English**: Listening, Reading, Grammar, Vocabulary, Writing; points per section.
  A typed Grammar answer also counts when it is a whole sentence with the asked words in it.
- **Academic English**: Multiple Choice (marked automatically, 80 points unless you change it)
  and Writing (by criteria, 20 points).
- **Education Society** (course ED110): English words to translate into Uzbek (20 points) and a multiple-choice
  test (20), both marked automatically, and two reflection questions (30 each). A translation counts with or without
  the apostrophe of o‘ and g‘. The importer reads the printed paper with its answer sheet
  (`src/lib/import/education.ts`).

Each type has its own Word template in the editor.

**Exam time**: one time for the whole exam (new tests) or a separate one for each section. One clock starts with the
first section, runs on through the others, and submits the exam when it runs out;
students can move between the sections, back and forward, until they submit. Leaving Listening while its recording
plays ends the recording (after a warning), so it cannot be paused that way. With separate times, sections are taken in order.

## AI marking of writing (course tests)

In the test editor, tick **AI marks the writing** for any test that is not IELTS. When a
student submits, Google Gemini scores each criterion of the test and writes feedback;
the result is labelled as AI's, and a teacher can change it at any time. IELTS writing
and Speaking are still marked by a teacher. The AI is told to be a little generous and to ignore
the length of the text; a **Punctuation** criterion gets full points instead of being judged.
Education Society answers are judged by what they say, in Uzbek or another language, not by their language.

- Create a key at <https://aistudio.google.com/apikey> and set `GEMINI_API_KEY`
  (locally in `.env.local`, on Vercel under **Settings → Environment Variables**, then
  redeploy). Without it, writing waits for the teacher as before.
- `GEMINI_MODEL` changes the models, tried in order (default
  `gemini-3.6-flash,gemini-3.5-flash-lite`: the second steps in when the first is busy).
- The free tier has per-minute and daily limits (20 requests a day for `gemini-3.6-flash` in December 2026): submissions over the limit are retried
  while the student's result page is open and whenever staff open Overview, Live or
  Submissions. After 3 failed tries the writing is left to the teacher.
- Google may use texts sent on the **free** tier to improve its products, and its terms
  do not allow the API in apps likely to be used by people under 18. Names and student
  IDs are not sent, but a student may write personal details in the text itself.

## Closing time, and going on later

A student who begins before **Closes** may finish the test: they have the length of the whole test since they began,
plus 30 minutes for the instructions. After that the attempt is submitted as it is, so nobody can stop between two
sections and go on at home. The same holds once a test is hidden. A test without a closing time that stays published
has no such limit.

## Subjects

Every test has a **Subject** (General English, Academic English, or any name typed in the editor). Tests, Submissions,
Live and the test menus can be narrowed to one subject once there are two. On the Users page an admin chooses a
teacher's subjects: that teacher then sees, marks, exports and emails only those,
and a new test offers only their exam types. A teacher with none chosen works with
every subject, and admins always do. Students and groups are shared by all.

## Deleted tests

**Delete test** moves a test to the bin at the bottom of the Tests page, with its submissions. Staff can restore it
(it comes back hidden from students); only an admin can delete it for good.

## Photo before the exam

With **Photo with the camera at the start** ticked in a test's rules (on for new tests), a student must take one
photo of themselves before the first section. Without a working camera the test cannot be started; to let someone
in, untick the rule and have them reload the page. Staff see the photo in Submissions. Photos are kept in the
database (never in the public Blob store) and are deleted with the submission. Browsers allow the camera only on
`https://` or `http://localhost`.

## Camera during the test

With the photo rule on, a second box, **The camera watches during the test** (off by default), keeps the camera on.
The student gets a warning when they look to the side for about 4 seconds, a phone is in the picture, their face is
gone for 6 seconds, another person sits next to them, or the camera is switched off. Staff see the number of
warnings on the Live page and in Submissions. The exam is never stopped, and there is no sound check.

Frames are looked at in the student's own browser (MediaPipe, in a worker: `public/vision/worker.js`); no photo or
video is kept or sent. The rules for a warning are in `src/lib/camera-watch.ts`. The first visit downloads about
12 MB. Where the check cannot run, the exam goes on and staff see that it was not working. It can be wrong (poor
light, a camera far to one side, a phone held below the desk), so do not decide on the warnings alone.

## Results by email

Submissions has a **Send by email** button: it sends every marked result in the list that has not been sent yet,
or has changed since, to `<student ID>@npuu.uz`. The correct answers are included only when the test shows them.
It appears once the mail account is set (locally in `.env.local`, on Vercel under **Settings → Environment
Variables**, then redeploy):

```
SMTP_USER=exam@npuu.uz
SMTP_PASS=<app password>
```

For a Google account, turn on 2-Step Verification and create the app password at
<https://myaccount.google.com/apppasswords>. Optional: `SMTP_HOST` (default `smtp.gmail.com`), `SMTP_PORT`
(default 465) and `STUDENT_EMAIL_DOMAIN` (default `npuu.uz`). Google limits how many messages an account may send
a day; when it is reached, the button says so and the rest can be sent the next day.

## How it works

- **Exam flow:** sections run Listening → Reading → Writing. Each starts with an
  instructions screen; the clock starts when the candidate presses Start and is
  enforced on the server, so closing the tab does not stop it. Answers autosave.
- **Exam interface:** split-screen reading with a draggable divider, text
  highlighting, "review" marks, a question navigator, text size and colour
  settings (black on white, white on black, yellow on black), and audio that plays
  once with no pause or seek.
- **Scoring:** raw scores convert to bands using the standard Listening and
  Academic Reading tables; tests with fewer than 40 questions are scaled.
  Writing = (Task 1 + 2 × Task 2) / 3, overall = average of four skills rounded
  to the nearest half band.
- **Answer keys never reach the browser.** Only the current section's questions
  are sent, with answers stripped.

## Creating tests

Staff panel → Tests → New test. First choose the **exam type**:

| | IELTS | General English |
|---|---|---|
| Sections | Listening, Reading, Writing, Speaking | Listening, Reading, Grammar, Vocabulary, Writing |
| Result | Bands 0–9, overall band | Points per section (default 20), total e.g. 83 / 100 |
| Writing | 4 IELTS criteria per task (bands) | The test's marking criteria, e.g. 4 × 5 points |
| Word template | IELTS template | General English template (final exam layout) |

In both types the teacher ticks which sections are **taken on the computer**;
unticked sections are left out of the test and of the total.

### General English (university course tests)

Upload the test exactly as it is printed for students (e.g. *Final Exam
Version A.docx*) after choosing **General English**. The downloadable template is the final exam
layout (Listening 20, Reading 20, Grammar 10, Vocabulary 10, Writing 20 points). The importer
(`src/lib/import/general.ts`) understands:

- headings like `SECTION 1. LISTENING (20 points)` — points (and minutes, if given), also with a sentence after them;
- `Task 1. …` headings, options `a) … b) … c)` (also typed on the question's own line), and
  questions numbered by Word's own list numbering (a line with a gap is the next question);
  where a gap gives the first letter (`in the w___`), both the whole word and the rest of it are accepted;
- a reading text before its tasks, with a short first line as its title (a paragraph Word split into lines is joined again);
- tasks numbered inside a section (`1 Read the adverts…`, `2 Complete the sentences…`)
  and `Questions 6-10. …` blocks (questions numbered 1–5 inside them are renumbered);
- options on one line (`A  6 pm   B  7 pm   C  8 pm`) or one per line;
- "Underline / Circle the correct word" questions (`There's any / none …`) → two choices;
- tick boxes (`a jar □ carton □ of jam`) → two choices;
- matching lists placed after the questions (`Speaker 1 ___` … then `A …`, `B …`);
- the writing task, its word limit (`Write 70-100 words`) and marking criteria
  (`Task Achievement: ___ / 5 points`);
- an optional `ANSWER KEY` at the end (`Listening: 1 B, 2 C …`, or `Section 1: Listening` then
  `1. b`, `6. B – False` one per line).

Exam rules, draft space and "MARKER USE ONLY" are skipped. Printed tests usually
have no answers, so the editor's **Answer key** panel lists every question:
click the right option or type the answer (several accepted answers separated by
`/`). The test can be saved once every question has an answer.

Each section's points are shared equally between its questions (10 questions ×
2 points = 20). Grammar answers that are whole sentences are compared ignoring
case, extra spaces and a final full stop. The teacher marks Writing with the
criteria on the submission page; the total appears when it is marked.

### Import from Word or PDF (IELTS)

Teachers write the test in Word and upload it. Click **Download the Word
template** in the editor: it explains the format and contains a complete example
test that imports as-is. In short:

```
A1 Midterm — Group 101          ← first line: the test's name (optional)
LISTENING (30 minutes)          ← section heading and its time
PART 1: At the library
Questions 1-4
Complete the notes. Write ONE WORD for each answer.
1. Opening day: ______ = Monday         ← "= answer" (several: = 5 / five)
5. What time does it close?
A) 6 pm
B) 7 pm *                               ← * marks the correct option
READING (60 min) … PASSAGE 1 …  WRITING … TASK 1 …  SPEAKING … PART 1 …
```

Question types are worked out automatically: options under a question → multiple
choice; an option list before the questions → matching; TRUE/FALSE/NOT GIVEN or
YES/NO/NOT GIVEN answers → those types; everything else → gap fill. Problems are
listed with their line number so the teacher can fix the document and upload it
again. Parsing happens on the server with no AI or internet access
(`src/lib/import/template.ts`, endpoint `POST /api/import`). After changing the
parser, rebuild the template with `npm run make:template`.

Accepted files (`src/lib/import/extract.ts`):

| File | How it is read |
|---|---|
| `.docx` | Best result (mammoth) |
| `.doc` (Word 97–2003) | Text is read with word-extractor |
| PDF with text | Text layer |
| Scanned PDF | Text recognition (Tesseract, English, offline) — up to 12 pages, a few seconds per page. Check the result carefully. |
| `.txt` | As is |

### Exam time

Under **Time for each section** the teacher sets the minutes for every section
in the test (filled in from the headings when a file is imported). Each
student's timer for a section starts when they open it and uses that time.

### Editing questions and texts

Below the import, **Questions and texts** shows the whole test, one tab per
section, and every part of it can be edited by hand. No JSON is needed.
- Listening: section or part audio (upload, or paste a link).
- Reading: texts with their paragraphs.
- Grammar / Vocabulary: parts.
- Writing: tasks with a picture and word limits, plus marking criteria.
- Speaking: questions with preparation and answer times.

Each part holds question groups: multiple choice, True/False/Not given,
Yes/No/Not given, fill in the gap, and matching. In a group you add, remove or
change questions, options and correct answers. The check under the editor lists
anything left to fix in plain words (e.g. "Reading › Text 1 › Q14 › text: is
empty"). **Renumber questions 1, 2, 3…** renumbers a section after big changes.
Do it before students take the test, since their answers are stored by number.
The content is still saved as JSON validated by `src/lib/test-schema.ts`.

### Classroom listening

For exams where all students sit in one room, tick **Classroom listening** in
the test editor. Students' computers then play no audio and show only the
questions. The teacher plays the recording through the room speakers from the
**Classroom audio** player on the editor's Listening tab. A listening section with no `audioUrl` at all works the same way, so
the teacher can also play the recording from a CD or USB stick.

Suggested order in the room: students press **Start Listening** → the teacher
starts the recording → students answer while listening.

### Writing and Speaking on the computer

In the test editor, **Writing on computer** and **Speaking on computer** decide
whether those sections are part of the test. Unticked, the section is left out
completely: students never see it, teachers don't grade it, and the overall band
is the average of the skills that *are* in the test (e.g. Listening + Reading).
A test with neither is scored automatically and shows as graded at once.

Speaking on the computer: each question has optional preparation time
(`prepSeconds`) and a time limit (`answerSeconds`). Students record their answer
with a microphone (they can listen back and record again until the section
ends); a teacher plays the recordings on the submission page and gives the
Speaking band. Recordings are stored privately in `data/recordings/` and removed
when the submission, test or student is deleted.

**Microphones need a secure page.** Browsers only allow the microphone on
`https://` or `http://localhost`. If students open the site by the server's IP
address over plain HTTP (e.g. `http://192.168.1.10:3000`), put it behind HTTPS
(for example a reverse proxy with a certificate), or in Chrome on each student
computer add the address at `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.

The Speaking instructions screen checks this for you: on an insecure page it
shows a warning with the address to add, otherwise a **Test microphone** button
with a level meter, so problems are found before the timer starts.

### Exam day: rules, live view and statistics

Each test has **Rules for students** in the editor:

- **Attempts per student** — 1 for a new test; empty = no limit. On a submission,
  **Allow another attempt** lets that student take the test once more (the old
  result stays; click again to take it back).
- **Opens / Closes** — platform time (Tashkent). Before it opens students see when
  it will; after it closes the test disappears from their list. A student who
  started before closing can still finish.
- **Access code** — students type it to start (case and spaces don't matter).
  Press **New code** and write it on the board when the exam begins.
- **Groups** — only these groups see the test (empty = everyone).
- **Shuffle answer options** — multiple-choice options in a different order for
  each student, without letters. Answers and marking are unchanged.

- **Shuffle the questions** — Grammar, Vocabulary and Multiple Choice questions in a
  different order for each student, always inside their group; the student sees them
  numbered 1, 2, 3 … A group with a heading keeps its order, and so do Listening and
  Reading. Do not use it when the questions of a group make one text. Results and
  emails use the numbers the student saw; staff see both. It counts for attempts
  started after it was switched on.

Staff can always open a test to try it out. **Make a copy** creates an unpublished
copy of a test (without dates or code) to make a new variant from.

During the exam:

- **Live** lists everyone taking a test: section, time left, when their answers
  were last saved (yellow after 3 minutes without a save) and how often they left
  the exam page. It refreshes every 15 seconds.
- **Stopped** (below the live list): students who left on an instructions screen more
  than 30 minutes ago. **Submit now** hands in what they have; an attempt with no
  section begun is removed instead, and the student can start again. The list also shows
  what else each student has taken: one who was moved to another version and handed that
  in can have the unfinished attempt removed.
- **Leaving the page** (another tab or program) while the clock runs is counted:
  the student sees a warning, and the teacher sees the number on the live view,
  the submission and in Excel. The exam itself goes on.
- **One computer per student**: signing in on another computer signs the first
  one out, so one account can't be used on two computers.
- Answers are saved **every 10 seconds** while a student works, and at once when
  they leave the page or finish a section.

**Statistics** shows, for a test (and optionally one group), the average, lowest
and highest score per section and overall, and for every question how many
students got it right — the hardest ones (under 40%) are listed first.

## Results in Excel

Staff panel → Submissions: filter by test, group, dates (From / To) and status, then
**Export to Excel**. The file has one sheet per test with the student, group, dates,
status, how often they left the exam page, and the scores of that test's sections (bands for IELTS; points, total
and % for General English). Endpoint: `GET /api/export` with the same filters
(`?test=3&group=101&from=2026-09-01&to=2026-09-30&status=graded`), staff only.

**Results for one day:** at the top of Submissions, pick the test (or all tests),
the group if you like, and the day, then **Download Excel**: everyone who took the test that day, in
alphabetical order, in a file named after the day
(`results-<test>-2026-12-05.xlsx`; endpoint `?day=2026-12-05`). When filtered
submissions still await grading, the page says how many, so you can finish
grading before exporting.

Days and times follow the platform's time zone, **Asia/Tashkent** by default
(the server itself may run in UTC, as on Vercel). To change it, set
`NEXT_PUBLIC_TIME_ZONE` (e.g. `Asia/Samarkand`) and rebuild.

## Backup

```bash
npm run backup
```

Copies the database (a consistent snapshot, safe while the server runs) plus
`data/uploads` and `data/recordings` into `backups/ielts-YYYY-MM-DD_HHMMSS.tar.gz`
and keeps the newest 14 archives. Options: `BACKUP_DIR` (where to write, e.g. a
USB or network drive) and `BACKUP_KEEP` (how many to keep).

Run it every night:

- **Windows** (Task Scheduler): create a daily task that runs
  `cmd /c cd /d C:\path\to\IELTSExamTaker && npm run backup`.
- **Linux/macOS** (cron): `0 2 * * * cd /path/to/IELTSExamTaker && npm run backup`.

To restore: stop the server, extract the archive and put `ielts.db`,
`uploads/` and `recordings/` back into `data/`, then start the server.
Keep a copy of the backups on another computer or drive.

## Tests

```bash
npm test               # unit tests (scoring, validation, importers, Excel table, languages)
npm run test:coverage  # same, with a coverage report (80% minimum)
npm run test:e2e       # browser tests (Playwright, uses installed Chrome)
```

The browser tests start their own server on port 3100 with a separate database
(`data/e2e.db`), import the General English template, take the test as a
student, grade it as a teacher, download the Excel file and check the forced
password change. Use `E2E_BROWSER=chromium` after `npx playwright install
chromium` if Chrome is not installed.

## Project layout

```
src/app/exam/          exam page + server actions (start, autosave, finish)
src/app/student/       student dashboard and results
src/app/admin/         staff panel: tests, submissions/grading, users
src/app/api/           media upload and range-aware media serving
src/components/exam/   exam UI (shell, questions, reading passage, audio)
src/lib/               auth, scoring, test schema, attempt logic, importers, Excel table
src/i18n/              interface texts (uz, ru, en)
src/db/                Drizzle schema (SQLite via libSQL)
scripts/seed.ts        demo data
scripts/backup.ts      backup (npm run backup)
tests/, e2e/           unit and browser tests
```

Uploaded files and the database live in `data/` (git-ignored). Back them up
with `npm run backup`.
