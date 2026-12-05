import { afterEach, describe, expect, it, vi } from "vitest";
import { databaseConfig } from "@/db/connection";
import { extensionOf, mediaFileName, SAFE_NAME } from "@/lib/media";

describe("mediaFileName", () => {
  it("makes a safe, readable name that the media route accepts", () => {
    const name = mediaFileName("Cambridge 18 — Test 1 (Part 2).MP3", "a1b2c3d4e5f6");
    expect(name).toBe("a1b2c3d4e5f6-cambridge-18-test-1-part-2.mp3");
    expect(SAFE_NAME.test(name)).toBe(true);
  });

  it("copes with names without letters or extension", () => {
    expect(mediaFileName("Аудио.wav", "000000000000")).toBe("000000000000-file.wav");
    expect(extensionOf("README")).toBe("");
    expect(extensionOf(".hidden")).toBe("");
  });
});

describe("databaseConfig", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses the local SQLite file by default", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("TURSO_DATABASE_URL", "");
    vi.stubEnv("VERCEL", "");
    expect(databaseConfig()).toEqual({ url: "file:./data/ielts.db", authToken: undefined });
  });

  it("uses Turso when the Vercel integration provides it", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("TURSO_DATABASE_URL", "libsql://ielts-org.turso.io");
    vi.stubEnv("TURSO_AUTH_TOKEN", "token");
    expect(databaseConfig()).toEqual({ url: "libsql://ielts-org.turso.io", authToken: "token" });
  });

  it("refuses a file database on Vercel, where it would be lost", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("TURSO_DATABASE_URL", "");
    vi.stubEnv("VERCEL", "1");
    expect(() => databaseConfig()).toThrow(/Turso/);
  });
});
