/**
 * Seeds the database with demo accounts and a sample test.
 * Run with: npm run db:seed   (safe to run more than once)
 */
import { createClient } from "@libsql/client";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { databaseConfig } from "../src/db/connection";
import { tests, users } from "../src/db/schema";
import { SAMPLE_TEST } from "../src/lib/sample-test";
import { testContentSchema } from "../src/lib/test-schema";

const config = databaseConfig();
const db = drizzle(createClient(config));
/** A hosted database is reachable from the internet: never give it accounts with public demo passwords. */
const hosted = !config.url.startsWith("file:");

/**
 * Passwords come from SEED_ADMIN_PASSWORD / SEED_TEACHER_PASSWORD / SEED_STUDENT_PASSWORD
 * (e.g. in .env.local). Without them the well-known demo passwords are used, and those
 * accounts must choose their own password at first sign-in.
 */
const DEMO_USERS = [
  { name: "Admin", email: "admin@ielts.local", env: "SEED_ADMIN_PASSWORD", demo: "admin123", role: "admin" as const },
  { name: "Teacher Demo", email: "teacher@ielts.local", env: "SEED_TEACHER_PASSWORD", demo: "teacher123", role: "teacher" as const },
  { name: "Student Demo", email: "student@ielts.local", env: "SEED_STUDENT_PASSWORD", demo: "student123", role: "student" as const },
];

async function main() {
  // Preview builds share the live database: only the production build may change it.
  if (process.env.VERCEL_ENV === "preview") return console.log("• preview build: database left alone");
  let adminId: number | undefined;
  for (const u of DEMO_USERS) {
    const [existing] = await db.select().from(users).where(eq(users.login, u.email));
    if (existing) {
      console.log(`• ${u.email} already exists`);
      if (u.role === "admin") adminId = existing.id;
      continue;
    }
    const fromEnv = process.env[u.env];
    if (fromEnv !== undefined && fromEnv.length < 8) throw new Error(`${u.env} must be at least 8 characters.`);
    if (hosted && !fromEnv) {
      // Whoever signed in first with the demo password could take the account over.
      console.log(`• skipped ${u.email}: set ${u.env} to create it on a hosted database`);
      continue;
    }
    const password = fromEnv ?? u.demo;
    const [row] = await db
      .insert(users)
      .values({
        name: u.name,
        login: u.email,
        role: u.role,
        passwordHash: await bcrypt.hash(password, 10),
        mustChangePassword: !fromEnv,
      })
      .returning({ id: users.id });
    if (u.role === "admin") adminId = row.id;
    console.log(
      fromEnv
        ? `✓ created ${u.role}: ${u.email} (password from ${u.env})`
        : `✓ created ${u.role}: ${u.email} / ${password}  — must be changed at first sign-in`,
    );
  }

  const title = "Sample Mock Test 1";
  const [existingTest] = await db.select().from(tests).where(eq(tests.title, title));
  if (!existingTest) {
    await db.insert(tests).values({
      title,
      subject: "IELTS",
      description: "A short demo test: Listening Part 1, Reading Passage 1 and both Writing tasks.",
      content: testContentSchema.parse(SAMPLE_TEST),
      published: true,
      createdBy: adminId,
    });
    console.log(`✓ created test: ${title}`);
  } else {
    console.log(`• test "${title}" already exists`);
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
