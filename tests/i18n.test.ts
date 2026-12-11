import { describe, expect, it } from "vitest";
import { fmt, formatDateIn, isLocale, localeFromHeader, LOCALES, MESSAGES } from "@/i18n";

/** Every text in a message tree, keyed by its dotted path. */
function flatten(value: unknown, path = ""): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof value === "string") out.set(path, value);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      for (const [p, s] of flatten(v, path ? `${path}.${k}` : k)) out.set(p, s);
    }
  }
  return out;
}

/** The values a text needs: "{name}", and "{n}" for a plural count "{n, plural, one {…} other {…}}". */
const placeholders = (s: string) =>
  [
    ...new Set(
      [...s.replace(/\{(\w+), plural,(?:\s*\w+ \{[^{}]*\})+\s*\}/g, "{$1}").matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
    ),
  ].sort();

describe("fmt", () => {
  it("picks the word form for a count", () => {
    const en = "{n, plural, one {# task} other {# tasks}} left";
    expect(fmt(en, { n: 1 })).toBe("1 task left");
    expect(fmt(en, { n: 0 })).toBe("0 tasks left");
    expect(fmt(en, { n: 21 })).toBe("21 tasks left");
    const ru = "{n, plural, one {# раз} few {# раза} other {# раз}}";
    expect([1, 2, 5, 21, 22].map((n) => fmt(ru, { n }))).toEqual(["1 раз", "2 раза", "5 раз", "21 раз", "22 раза"]);
    expect(fmt(en, {})).toBe(en);
  });

  it("fills placeholders and leaves unknown ones alone", () => {
    expect(fmt("Hello, {name}! {n} new", { name: "Ali", n: 3 })).toBe("Hello, Ali! 3 new");
    expect(fmt("{missing} stays", {})).toBe("{missing} stays");
  });
});

describe("localeFromHeader", () => {
  it("picks the best supported language by q-value", () => {
    expect(localeFromHeader("ru-RU,ru;q=0.9,en;q=0.8")).toBe("ru");
    expect(localeFromHeader("de-DE,de;q=0.9,uz;q=0.5,en;q=0.7")).toBe("en");
    expect(localeFromHeader("uz-Latn-UZ")).toBe("uz");
  });

  it("returns null when nothing matches", () => {
    expect(localeFromHeader("de,fr;q=0.5")).toBeNull();
    expect(localeFromHeader(null)).toBeNull();
    expect(localeFromHeader("")).toBeNull();
  });
});

describe("locales", () => {
  it("recognises only supported codes", () => {
    expect(isLocale("uz")).toBe(true);
    expect(isLocale("de")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });

  it("formats dates per language and shows a dash for none", () => {
    const d = new Date(Date.UTC(2026, 0, 15, 9, 30));
    expect(formatDateIn("en", null)).toBe("—");
    for (const l of LOCALES) expect(formatDateIn(l, d)).toMatch(/2026/);
  });
});

describe("message files", () => {
  const en = flatten(MESSAGES.en);

  for (const locale of ["uz", "ru"] as const) {
    const other = flatten(MESSAGES[locale]);

    it(`${locale} has every English key and no extra ones`, () => {
      expect([...other.keys()].sort()).toEqual([...en.keys()].sort());
    });

    it(`${locale} keeps the same {placeholders}`, () => {
      for (const [key, text] of en) {
        expect(placeholders(other.get(key) ?? ""), key).toEqual(placeholders(text));
      }
    });

    it(`${locale} has no empty texts, including the exam help`, () => {
      const empty = [...other].filter(([, s]) => !s.trim()).map(([k]) => k);
      expect(empty).toEqual([]);
    });
  }
});
