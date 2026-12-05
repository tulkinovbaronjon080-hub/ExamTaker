import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { DEFAULT_LOCALE, formatDateIn, isLocale, type Locale, LOCALE_COOKIE, localeFromHeader, MESSAGES } from "./index";

/** The interface language: the user's choice (cookie), else the browser's language, else English. */
export const getLocale = cache(async (): Promise<Locale> => {
  const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(chosen)) return chosen;
  return localeFromHeader((await headers()).get("accept-language")) ?? DEFAULT_LOCALE;
});

export async function getMessages() {
  return MESSAGES[await getLocale()];
}

/** Dates in the interface language. */
export async function dateFormatter() {
  const locale = await getLocale();
  return (d: Date | null | undefined) => formatDateIn(locale, d);
}
