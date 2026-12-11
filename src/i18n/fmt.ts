/**
 * fmt("Hello, {name}", { name: "Ali" }) → "Hello, Ali". Unknown placeholders are left as they are.
 *
 * Counts pick their word form: "{n, plural, one {# task} other {# tasks}}" → "1 task", "3 tasks"
 * (# is the number). Russian texts may also use few / many: "{n, plural, one {# раз} few {# раза} other {# раз}}".
 * The rules follow the text's own script (Cyrillic → Russian, otherwise English, which Uzbek matches:
 * Uzbek texts simply give one form, "{n} ta savol").
 *
 * Kept apart from ./index so client components can use it without bundling every language.
 */
const PLURAL = /\{(\w+), plural,((?:\s*\w+ \{[^{}]*\})+)\s*\}/g;
const FORM = /(\w+) \{([^{}]*)\}/g;
const rules = { ru: new Intl.PluralRules("ru"), en: new Intl.PluralRules("en") };

export function fmt(text: string, values: Record<string, string | number>): string {
  const pr = /[\u0400-\u04FF]/.test(text) ? rules.ru : rules.en;
  return text
    .replace(PLURAL, (m, k: string, body: string) => {
      if (!(k in values)) return m;
      const n = Number(values[k]);
      const forms = Object.fromEntries(Array.from(body.matchAll(FORM), (f) => [f[1], f[2]]));
      return (forms[pr.select(n)] ?? forms.other ?? "").replace(/#/g, String(values[k]));
    })
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}
