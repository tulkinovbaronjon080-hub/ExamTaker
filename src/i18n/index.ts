import { en, type Messages } from "./en";
import type { Locale } from "./locales";
import { ru } from "./ru";
import { uz } from "./uz";

export type { Messages };
export { fmt } from "./fmt";
export * from "./locales";

/** Every language's texts. Server code picks one with getMessages(); client components receive theirs as props. */
export const MESSAGES: Record<Locale, Messages> = { uz, ru, en };
