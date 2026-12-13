/**
 * Brings a hosted database (Turso) up to the current schema using the SQL files in drizzle/.
 * Runs on Vercel before every build (npm run vercel-build). Safe to run again: applied
 * migrations are recorded in the database and skipped.
 *
 * Local SQLite files are set up with `npm run db:push` instead, so this script leaves them alone.
 * After changing src/db/schema.ts, run `npx drizzle-kit generate` and commit the new file in drizzle/.
 */
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { databaseConfig } from "../src/db/connection";

async function main() {
  // Preview builds share the live database: only the production build may change it.
  if (process.env.VERCEL_ENV === "preview") return console.log("• preview build: database left alone");
  const config = databaseConfig();
  if (config.url.startsWith("file:")) {
    console.log("• local database: skipped (use npm run db:push)");
    return;
  }
  const client = createClient(config);
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  client.close();
  console.log("✓ database schema is up to date");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
