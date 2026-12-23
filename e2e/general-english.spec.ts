import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { PASSWORDS } from "../playwright.config";
import { dayIn } from "../src/lib/time";

/**
 * The whole General English journey:
 * teacher imports the Word template → student takes the test → teacher marks the
 * writing → the student sees the total, and the teacher can export it to Excel.
 */

const TEMPLATE = path.join(process.cwd(), "public", "templates", "general-english-template.docx");
const visible = (page: Page, selector: string) => page.locator(`${selector} >> visible=true`);

async function login(page: Page, who: "teacher" | "student") {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.fill("#login", `${who}@ielts.local`);
  await page.fill("#password", who === "teacher" ? PASSWORDS.SEED_TEACHER_PASSWORD : PASSWORDS.SEED_STUDENT_PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL(who === "student" ? "**/student" : "**/admin");
}

/** The users page with its (folded) add-student and add-user forms opened. */
async function openUserForms(page: Page) {
  await page.goto("/admin/users");
  await visible(page, "summary").filter({ hasText: "Add students or staff" }).click();
}

async function startSection(page: Page, name: string) {
  await visible(page, "button").filter({ hasText: `Start ${name}` }).click();
  await visible(page, "[role=timer]").waitFor();
}

async function finishSection(page: Page) {
  await visible(page, "header button").filter({ hasText: /Finish section|Submit test/ }).click();
  await visible(page, '[role="dialog"] button').filter({ hasText: /Finish section|Submit test/ }).click();
}

test("General English: import → take → mark → result → export", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => d.accept());

  /* Teacher imports the Word template (it has an answer key, so it is complete). */
  await login(page, "teacher");
  await page.goto("/admin/tests/new");
  await visible(page, 'input[name="examType"][value="general"]').check();
  await visible(page, '[aria-label="Import test from Word or PDF"]').setInputFiles(TEMPLATE);
  await expect(visible(page, "[role=status]")).not.toContainText("Reading the file…");
  await expect(visible(page, "#title")).toHaveValue("Final Exam — General English");
  await expect(visible(page, "summary").filter({ hasText: "Answer key" })).toContainText("20 / 20");
  // A course test's True/False questions have no NOT GIVEN (that is IELTS only).
  await visible(page, "summary").filter({ hasText: "Questions and texts" }).click();
  await page.getByRole("tab", { name: "Reading" }).click();
  const types = page.getByRole("tabpanel").getByLabel("Question type").first();
  await expect(types.locator("option[value=tfng]")).toHaveText("True / False");
  // A time for each section, so every section has its own start screen.
  await visible(page, "label").filter({ hasText: "A separate time for each section" }).click();
  // No photo step: the test browser has no camera.
  await visible(page, 'input[name="requirePhoto"]').uncheck();
  await visible(page, 'input[name="published"]').check();
  await visible(page, "button").filter({ hasText: "Create test" }).click();
  await page.waitForURL(/\/admin\/tests\/\d+$/);

  /* Student takes it. */
  await login(page, "student");
  const card = visible(page, "article").filter({ hasText: "Final Exam" });
  await card.getByRole("button").first().click();
  await page.waitForURL("**/exam/**");
  const attemptUrl = page.url();
  await expect(visible(page, "main").first()).toContainText("General English");

  // Listening: Q1–3 are right, Q4–6 are left empty → 3/6 of 20 = 10.
  await startSection(page, "Listening");
  await page.locator('input[name="L1"][value="A"]').check({ force: true });
  await page.locator('input[name="L2"][value="C"]').check({ force: true });
  await page.locator('input[name="L3"][value="B"]').check({ force: true });
  await finishSection(page);

  // Reading: nothing answered → 0.
  await startSection(page, "Reading");
  await finishSection(page);

  // Grammar: Q3 "saw" is right → 1/5 of 10 = 2.
  await startSection(page, "Grammar");
  await visible(page, 'input[aria-label="Question 3"]').fill("saw");
  await finishSection(page);

  // Vocabulary: all right, Q1 typed without the letter the paper gives ("p___") → 10.
  await startSection(page, "Vocabulary");
  await visible(page, 'input[aria-label="Question 1"]').fill("harmacy");
  await visible(page, 'input[aria-label="Question 2"]').fill("bedroom");
  await visible(page, 'input[aria-label="Question 3"]').fill("cold");
  await finishSection(page);

  await startSection(page, "Writing");
  await expect(visible(page, "main").first()).toContainText("50–70 words");
  await visible(page, "textarea").fill("Last summer I went to Samarkand with my family. ".repeat(8));
  await finishSection(page);
  await page.waitForURL("**/student/results/**");

  /* Teacher marks the writing: 4 + 4 + 3 + 5 = 16 → total 10 + 0 + 2 + 10 + 16 = 38 of 80. */
  const attemptId = attemptUrl.split("/").pop();
  await login(page, "teacher");
  await page.goto(`/admin/attempts/${attemptId}`);
  const selects = visible(page, 'select[name^="wr_"]');
  await expect(selects).toHaveCount(4);
  for (const [i, mark] of ["4", "4", "3", "5"].entries()) await selects.nth(i).selectOption(mark);
  await visible(page, "button").filter({ hasText: "Save marks" }).click();
  await expect(visible(page, "p").filter({ hasText: "Marks saved" })).toBeVisible();

  /* Excel export for this test. */
  await page.goto("/admin/attempts");
  const download = page.waitForEvent("download");
  await visible(page, "a").filter({ hasText: "Export to Excel" }).click();
  expect((await download).suggestedFilename()).toMatch(/^results-all-tests-\d{4}-\d{2}-\d{2}\.xlsx$/);

  /* One-day Excel: today's submissions, named after the day. */
  await visible(page, "summary").filter({ hasText: "Results for one day" }).click();
  const dayDownload = page.waitForEvent("download");
  await visible(page, "button").filter({ hasText: "Download Excel" }).click();
  const dayFile = await dayDownload;
  expect(dayFile.suggestedFilename()).toBe(`results-all-tests-${dayIn(new Date())}.xlsx`);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await dayFile.path());
  const sheet = book.worksheets[0];
  expect(sheet.rowCount).toBe(2); // header + the one student
  expect(sheet.getRow(2).values).toContain("Graded");

  /* Student sees the total. */
  await login(page, "student");
  await page.goto(`/student/results/${attemptId}`);
  await expect(visible(page, "main").first()).toContainText("38 / 80");

  expect(errors).toEqual([]);
});

test("a temporary password must be changed before using the site", async ({ page }) => {
  await login(page, "teacher");
  await openUserForms(page);
  await visible(page, "#name").fill("New Student");
  await visible(page, "#login").fill("new.student@ielts.local");
  await visible(page, "#password").fill("temp1234");
  await visible(page, "button").filter({ hasText: "Create account" }).click();
  await expect(visible(page, "p").filter({ hasText: "Account created" })).toBeVisible();

  await page.context().clearCookies();
  await page.goto("/login");
  await page.fill("#login", "new.student@ielts.local");
  await page.fill("#password", "temp1234");
  await page.click("button[type=submit]");
  await page.waitForURL("**/account/password");

  // Other pages send them back until the password is changed.
  await page.goto("/student");
  await page.waitForURL("**/account/password");

  await page.fill("#current", "temp1234");
  await page.fill("#next", "my-own-password");
  await page.fill("#confirm", "my-own-password");
  await page.click("button[type=submit]");
  await page.waitForURL("**/student");
});

test("students added from a list sign in with their student ID", async ({ page }) => {
  await login(page, "teacher");
  await openUserForms(page);
  // As copied from Excel: row number, student ID, full name.
  await visible(page, "textarea[name=list]").fill("No\tStudent ID\tFull name\n1\tU2210345\tAliyev Vali\n2\tU2210346\tKarimova Dilnoza");
  await visible(page, "button").filter({ hasText: "Add students" }).click();
  await expect(visible(page, "p").filter({ hasText: "Students added: 2" })).toBeVisible();
  await expect(visible(page, "p").filter({ hasText: "Karimova Dilnoza" })).toBeVisible();

  // The ID is the first password; case and spaces don't matter.
  await page.context().clearCookies();
  await page.goto("/login");
  await page.fill("#login", "u22 10345");
  await page.fill("#password", "U2210345");
  await page.click("button[type=submit]");
  await page.waitForURL("**/account/password");

  // One password for the whole list, kept as it is: straight to the student page, no way to change it.
  // A password students keep needs 8 characters (a first password they replace needs 6).
  await login(page, "teacher");
  await openUserForms(page);
  await visible(page, "#bulk-password").fill("12345678");
  await page.getByRole("checkbox", { name: "Students must choose their own password" }).uncheck();
  await visible(page, "textarea[name=list]").fill("U2210400\tToshmatov Ali");
  await visible(page, "button").filter({ hasText: "Add students" }).click();
  await expect(visible(page, "p").filter({ hasText: "Students added: 1" })).toBeVisible();
  await page.context().clearCookies();
  await page.goto("/login");
  await page.fill("#login", "U2210400");
  await page.fill("#password", "12345678");
  await page.click("button[type=submit]");
  await page.waitForURL("**/student");
  await page.goto("/account/password");
  await page.waitForURL("**/student");
});

test("exam rules: group, access code, one attempt, one computer, live view", async ({ page, browser }) => {
  page.on("dialog", (d) => d.accept());

  /* A student in group G1, and a test only for G1 that needs a code. */
  await login(page, "teacher");
  await openUserForms(page);
  await visible(page, "#bulk-group").fill("G1");
  await visible(page, "textarea[name=list]").fill("U2299001\tRules Student");
  await visible(page, "button").filter({ hasText: "Add students" }).click();
  await expect(visible(page, "p").filter({ hasText: "Students added: 1" })).toBeVisible();

  await page.goto("/admin/tests/new");
  await visible(page, "#title").fill("Rules test");
  await expect(visible(page, "#maxAttempts")).toHaveValue("1");
  await visible(page, "#accessCode").fill("room42");
  await visible(page, "#groups").fill("G1");
  await visible(page, 'input[name="shuffleOptions"]').check();
  // No photo step: the test browser has no camera.
  await visible(page, 'input[name="requirePhoto"]').uncheck();
  await visible(page, 'input[name="published"]').check();
  await visible(page, "button").filter({ hasText: "Create test" }).click();
  await page.waitForURL(/\/admin\/tests\/\d+$/);
  const testId = page.url().split("/").pop();
  await expect(visible(page, "#accessCode")).toHaveValue("ROOM42");

  /* The student signs in (ID = first password), then needs the code. */
  await page.context().clearCookies();
  await page.goto("/login");
  await page.fill("#login", "U2299001");
  await page.fill("#password", "U2299001");
  await page.click("button[type=submit]");
  await page.waitForURL("**/account/password");
  await page.fill("#current", "U2299001");
  await page.fill("#next", "rules-pass-123");
  await page.fill("#confirm", "rules-pass-123");
  await page.click("button[type=submit]");
  await page.waitForURL("**/student");

  const card = visible(page, "article").filter({ hasText: "Rules test" });
  await card.getByLabel("Access code").fill("WRONG1");
  await card.getByRole("button", { name: "Start" }).click();
  await expect(card.getByRole("alert")).toContainText("Wrong access code");
  await card.getByLabel("Access code").fill("room 42");
  await card.getByRole("button", { name: "Start" }).click();
  await page.waitForURL("**/exam/**");
  const attemptId = page.url().split("/").pop();

  /* Signing in on a second computer signs the first one out. */
  const other = await browser.newContext({ locale: "en-US", viewport: { width: 1440, height: 1000 } });
  const second = await other.newPage();
  second.on("dialog", (d) => d.accept());
  await second.goto("/login");
  await second.fill("#login", "u2299001");
  await second.fill("#password", "rules-pass-123");
  await second.click("button[type=submit]");
  await second.waitForURL("**/student");
  await page.reload();
  await page.waitForURL("**/login?reason=elsewhere");
  await expect(visible(page, "[role=status]")).toContainText("another computer");

  /* Leaving the exam page while the clock runs is counted. */
  await second.goto(`/exam/${attemptId}`);
  await startSection(second, "Listening");
  // Another tab hides the page, which counts at once (a lost focus counts only after 2 seconds away).
  await second.evaluate(() => {
    const show = (state: string) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    show("hidden");
    show("visible");
  });
  await expect(second.getByRole("status").filter({ hasText: "You left the exam page once" })).toBeVisible();

  /* The teacher sees it live. */
  await login(page, "teacher");
  await page.goto("/admin/live");
  const liveRow = visible(page, "tr").filter({ hasText: "Rules Student" });
  await expect(liveRow).toContainText("Listening");
  await expect(liveRow).toContainText("G1");
  await expect(liveRow.locator("td").nth(5)).toHaveText("1");

  /* The student finishes every section; the test can't be started again. */
  // The sample test: Listening (running now), Reading, Writing, on one clock (the default for a new test): the
  // student moves on without a new start screen and submits at the end.
  for (const name of ["Reading", "Writing"]) {
    await visible(second, "header button").filter({ hasText: "Next section" }).click();
    await expect(visible(second, "header").first()).toContainText(`${name} ·`);
  }
  await finishSection(second);
  await second.waitForURL("**/student/results/**");
  await second.goto("/student");
  // Used up: the test is gone from the student's list (the result stays under My results).
  await expect(visible(second, "article").filter({ hasText: "Rules test" })).toHaveCount(0);
  await expect(visible(second, "td").filter({ hasText: "Rules test" })).toHaveCount(1);

  /* Statistics, and the teacher allows one more attempt. */
  await page.goto(`/admin/stats?test=${testId}`);
  await expect(visible(page, "h2").filter({ hasText: "Scores (1 students)" })).toBeVisible();
  await page.goto(`/admin/attempts/${attemptId}`);
  await expect(visible(page, "main").first()).toContainText("left the exam page once");
  await visible(page, "button").filter({ hasText: "Allow another attempt" }).click();
  await expect(visible(page, "button").filter({ hasText: "Take back extra attempt" })).toBeVisible();
  await second.reload();
  await expect(visible(second, "article").filter({ hasText: "Rules test" }).getByRole("button", { name: "Start" })).toBeEnabled();
  await other.close();

  /* Ten wrong passwords lock the login for a while. */
  await page.context().clearCookies();
  await page.goto("/login");
  for (let i = 0; i < 10; i++) {
    await page.fill("#login", "nobody@uni.uz");
    await page.fill("#password", `wrong-${i}`);
    // Wait for each answer: the form is cleared when it arrives.
    await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.click("button[type=submit]")]);
    await expect(page.locator("form [role=alert]")).toContainText(i < 9 ? "incorrect" : "Too many wrong passwords", { ignoreCase: true });
  }
});

test("teachers edit texts and questions without JSON", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await login(page, "teacher");
  await page.goto("/admin/tests/new");
  await visible(page, "#title").fill("Edited in the builder");
  await expect(page.locator("textarea[name=content]")).toHaveCount(0);

  // The editor is folded until the teacher opens it.
  const panel = page.getByRole("tabpanel");
  await expect(panel).toBeHidden();
  await visible(page, "summary").filter({ hasText: "Questions and texts" }).click();
  await expect(panel).toBeVisible();
  await page.getByRole("tab", { name: "Reading" }).click();
  await panel.getByLabel("Title").first().fill("The History of Tea");

  // A new "fill in the gap" group in the first text.
  const add = panel.getByRole("button", { name: "+ Add question group" }).first();
  await add.locator("xpath=preceding-sibling::select").selectOption("gap");
  await add.click();
  // The check under the editor (the save bar has a short live status of its own).
  const status = page.locator("div[aria-live=polite]");
  await expect(status).toContainText("Reading › Text 1");
  await expect(status).toContainText("is empty");

  await panel.getByPlaceholder("Sentence with the gap marked ___").last().fill("Tea reached Europe in ___.");
  const answer = panel.getByPlaceholder("answer (several accepted: a / b)").last();
  await answer.fill("1610 / the 17th century");
  await answer.press("Enter");
  await expect(status).toContainText("Valid —");

  await visible(page, "button").filter({ hasText: "Create test" }).click();
  await page.waitForURL(/\/admin\/tests\/\d+$/);
  await page.reload();
  await visible(page, "summary").filter({ hasText: "Questions and texts" }).click();
  await page.getByRole("tab", { name: "Reading" }).click();
  await expect(panel.getByLabel("Title").first()).toHaveValue("The History of Tea");
  await expect(panel.getByPlaceholder("Sentence with the gap marked ___").last()).toHaveValue("Tea reached Europe in ___.");
  await expect(panel.getByPlaceholder("answer (several accepted: a / b)").last()).toHaveValue("1610 / the 17th century");
});
