import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests: npm run test:e2e
 * Starts its own dev server on port 3100 with a fresh database (data/e2e.db),
 * so it never touches the real data in data/ielts.db.
 * Uses the installed Google Chrome; without it run `npx playwright install chromium`
 * and set E2E_BROWSER=chromium.
 */
const PORT = 3100;
const PASSWORDS = {
  SEED_ADMIN_PASSWORD: "e2e-admin-pass",
  SEED_TEACHER_PASSWORD: "e2e-teacher-pass",
  SEED_STUDENT_PASSWORD: "e2e-student-pass",
};

export default defineConfig({
  testDir: "e2e",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.E2E_BROWSER === "chromium" ? undefined : "chrome",
    viewport: { width: 1440, height: 1000 },
    // The interface follows the browser language; the tests check the English texts.
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `node e2e/prepare-db.mjs && npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: { DATABASE_URL: "file:./data/e2e.db", ...PASSWORDS },
  },
});

export { PASSWORDS };
