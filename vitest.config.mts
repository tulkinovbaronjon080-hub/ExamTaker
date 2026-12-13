import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // The tests also run in the build on Vercel: they must not see its database, keys or passwords.
    env: {
      NODE_ENV: "test",
      AUTH_SECRET: "only-for-the-tests-not-a-real-secret",
      ...Object.fromEntries([
        "VERCEL",
        "DATABASE_URL",
        "DATABASE_AUTH_TOKEN",
        "TURSO_DATABASE_URL",
        "TURSO_AUTH_TOKEN",
        "BLOB_READ_WRITE_TOKEN",
        "GEMINI_API_KEY",
        "GEMINI_MODEL",
        "GOOGLE_API_KEY",
        "SMTP_HOST",
        "SMTP_PORT",
        "SMTP_USER",
        "SMTP_PASS",
        "STUDENT_EMAIL_DOMAIN",
      ].map((name) => [name, ""])),
    },
    coverage: {
      provider: "v8",
      // The pure logic: marking, validation, importers and result tables.
      include: [
        "src/lib/scoring.ts",
        "src/lib/test-schema.ts",
        "src/lib/result-table.ts",
        "src/lib/import/template.ts",
        "src/lib/import/general.ts",
      ],
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 70 },
      reporter: ["text", "html"],
    },
  },
});
