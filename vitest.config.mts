import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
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
