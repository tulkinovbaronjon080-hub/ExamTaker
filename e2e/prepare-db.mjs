// Fresh database for the end-to-end tests (DATABASE_URL=file:./data/e2e.db, set by playwright.config.ts).
import { execSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

const url = process.env.DATABASE_URL ?? "";
if (!url.endsWith("e2e.db")) {
  throw new Error(`Refusing to reset ${url || "the default database"}: E2E tests must use data/e2e.db.`);
}
const file = url.slice("file:".length);
mkdirSync("data", { recursive: true });
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(file + suffix, { force: true });

execSync("npx drizzle-kit push --force", { stdio: "inherit" });
execSync("npx tsx scripts/seed.ts", { stdio: "inherit" });
