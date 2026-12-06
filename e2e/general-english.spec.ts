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
  await expect(visible(page, "#title")).toHaveValue("Assignment 1 — General English");
  await expect(visible(page, "summary").filter({ hasText: "Answer key" })).toContainText("17 / 17");
  await visible(page, 'input[name="published"]').check();
  await visible(page, "button").filter({ hasText: "Create test" }).click();
  await page.waitForURL(/\/admin\/tests\/\d+$/);

  /* Student takes it. */
  await login(page, "student");
  const card = visible(page, "article").filter({ hasText: "Assignment 1" });
  await card.getByRole("button").first().click();
  await page.waitForURL("**/exam/**");
  const attemptUrl = page.url();
  await expect(visible(page, "main").first()).toContainText("General English");

  // Listening: Q1 = B and Q2 = C are right, the matching questions are left empty → 2/5 of 20 = 8.
  await startSection(page, "Listening");
  await page.locator('input[name="L1"][value="B"]').check({ force: true });
  await page.locator('input[name="L2"][value="C"]').check({ force: true });
  await finishSection(page);

  // Reading: nothing answered → 0.
  await startSection(page, "Reading");
  await finishSection(page);

  // Grammar: Q3 "went" is right → 1/4 of 20 = 5.
  await startSection(page, "Grammar");
  await visible(page, 'input[aria-label="Question 3"]').fill("went");
  await finishSection(page);

  // Vocabulary: nothing answered → 0.
  await startSection(page, "Vocabulary");
  await finishSection(page);

  await startSection(page, "Writing");
  await expect(visible(page, "main").first()).toContainText("70–100 words");
  await visible(page, "textarea").fill("Last summer I went to Samarkand with my family. ".repeat(8));
  await finishSection(page);
  await page.waitForURL("**/student/results/**");

  /* Teacher marks the writing: 4 + 4 + 3 + 5 = 16 → total 8 + 0 + 5 + 0 + 16 = 29. */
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
  await expect(visible(page, "main").first()).toContainText("29 / 100");

  expect(errors).toEqual([]);
});

test("a temporary password must be changed before using the site", async ({ page }) => {
  await login(page, "teacher");
  await page.goto("/admin/users");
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
  await page.goto("/admin/users");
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
});

test("teachers edit texts and questions without JSON", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await login(page, "teacher");
  await page.goto("/admin/tests/new");
  await visible(page, "#title").fill("Edited in the builder");
  await expect(page.locator("textarea[name=content]")).toHaveCount(0);

  const panel = page.getByRole("tabpanel");
  await page.getByRole("tab", { name: "Reading" }).click();
  await panel.getByLabel("Title").first().fill("The History of Tea");

  // A new "fill in the gap" group in the first text.
  const add = panel.getByRole("button", { name: "+ Add question group" }).first();
  await add.locator("xpath=preceding-sibling::select").selectOption("gap");
  await add.click();
  const status = page.locator("[aria-live=polite]");
  await expect(status).toContainText("Reading › Text 1");
  await expect(status).toContainText("is empty");

  await panel.getByPlaceholder("Sentence with the gap marked ___").last().fill("Tea reached Europe in ___.");
  const answer = panel.getByPlaceholder("answer (several accepted: a / b)").last();
  await answer.fill("1610 / the 17th century");
  await answer.press("Enter");
  await expect(status).toContainText("✓ Valid");

  await visible(page, "button").filter({ hasText: "Create test" }).click();
  await page.waitForURL(/\/admin\/tests\/\d+$/);
  await page.reload();
  await page.getByRole("tab", { name: "Reading" }).click();
  await expect(panel.getByLabel("Title").first()).toHaveValue("The History of Tea");
  await expect(panel.getByPlaceholder("Sentence with the gap marked ___").last()).toHaveValue("Tea reached Europe in ___.");
  await expect(panel.getByPlaceholder("answer (several accepted: a / b)").last()).toHaveValue("1610 / the 17th century");
});
