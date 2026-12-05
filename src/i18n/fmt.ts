/**
 * fmt("Hello, {name}", { name: "Ali" }) → "Hello, Ali". Unknown placeholders are left as they are.
 * Kept apart from ./index so client components can use it without bundling every language.
 */
export function fmt(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}
