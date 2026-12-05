/**
 * Backs up the database and every uploaded file into one dated archive.
 *
 *   npm run backup
 *
 * Result: backups/ielts-2026-12-05_183000.tar.gz containing
 *   ielts.db      a consistent copy of the database (SQLite VACUUM INTO, safe while the app runs)
 *   uploads/      audio and images used in tests
 *   recordings/   students' speaking recordings
 *
 * Settings (environment variables, optional):
 *   DATABASE_URL  default file:./data/ielts.db
 *   BACKUP_DIR    where archives go, default ./backups (use another disk if you can)
 *   BACKUP_KEEP   how many newest archives to keep, default 14 (0 = keep all)
 *
 * Restore: stop the app, extract the archive, copy ielts.db to data/ielts.db and the
 * two folders into data/, start the app again.
 */
import { createClient } from "@libsql/client";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DB_URL = process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL || "file:./data/ielts.db";
const BACKUP_DIR = path.resolve(ROOT, process.env.BACKUP_DIR ?? "backups");
const KEEP = Number.parseInt(process.env.BACKUP_KEEP ?? "14", 10);
const FOLDERS = ["uploads", "recordings"];

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function sizeOf(file: string): string {
  const mb = statSync(file).size / 1024 / 1024;
  return mb < 1 ? `${Math.max(1, Math.round(mb * 1024))} KB` : `${mb.toFixed(1)} MB`;
}

/** Remove the oldest archives so only the newest `keep` remain. */
function pruneOld(dir: string, keep: number): string[] {
  if (!(keep > 0) || !existsSync(dir)) return [];
  const archives = readdirSync(dir)
    .filter((f) => /^ielts-\d{4}-\d{2}-\d{2}_\d{6}\.tar\.gz$/.test(f))
    .sort()
    .reverse();
  const old = archives.slice(keep);
  for (const f of old) rmSync(path.join(dir, f));
  return old;
}

async function main() {
  if (!DB_URL.startsWith("file:")) {
    throw new Error(
      `Only a local SQLite database can be backed up by this script (${DB_URL}). A Turso database is backed up by Turso (point-in-time restore in its dashboard).`,
    );
  }
  const dbFile = path.resolve(ROOT, DB_URL.slice("file:".length));
  if (!existsSync(dbFile)) throw new Error(`Database not found: ${dbFile}`);

  const name = `ielts-${stamp()}`;
  const work = path.join(BACKUP_DIR, name);
  mkdirSync(work, { recursive: true });

  try {
    // 1. Database: VACUUM INTO writes a clean, consistent copy even while the app is running.
    const client = createClient({ url: DB_URL });
    const target = path.join(work, "ielts.db").replace(/'/g, "''");
    await client.execute(`VACUUM INTO '${target}'`);
    client.close();

    // 2. Uploaded audio/images and speaking recordings.
    const dataDir = path.dirname(dbFile);
    for (const folder of FOLDERS) {
      const src = path.join(dataDir, folder);
      if (existsSync(src)) cpSync(src, path.join(work, folder), { recursive: true });
    }

    // 3. One compressed archive (tar ships with Windows 10+, macOS and Linux).
    const archive = path.join(BACKUP_DIR, `${name}.tar.gz`);
    execFileSync("tar", ["-czf", `${name}.tar.gz`, name], { cwd: BACKUP_DIR, stdio: "inherit" });
    rmSync(work, { recursive: true, force: true });

    const removed = pruneOld(BACKUP_DIR, KEEP);
    console.log(`✓ Backup saved: ${archive} (${sizeOf(archive)})`);
    if (removed.length) console.log(`• Removed ${removed.length} old backup(s), keeping the newest ${KEEP}.`);
  } catch (err) {
    // Leave nothing half-written behind.
    rmSync(work, { recursive: true, force: true });
    throw err;
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("✗ Backup failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
