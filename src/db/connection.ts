/**
 * Where the database lives. Shared by the app, drizzle.config.ts and scripts/seed.ts.
 *
 * - Local / classroom server: a SQLite file (default file:./data/ielts.db).
 * - Vercel: a hosted libSQL database (Turso). The Vercel–Turso integration sets
 *   TURSO_DATABASE_URL and TURSO_AUTH_TOKEN; DATABASE_URL / DATABASE_AUTH_TOKEN also work.
 */
export function databaseConfig(): { url: string; authToken?: string } {
  const url = process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL || "file:./data/ielts.db";
  const authToken = process.env.DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN || undefined;
  if (process.env.VERCEL && url.startsWith("file:")) {
    // Vercel's disk is read-only and wiped between requests: a file database would lose every answer.
    throw new Error("On Vercel, connect a Turso database (TURSO_DATABASE_URL and TURSO_AUTH_TOKEN).");
  }
  return { url, authToken };
}
