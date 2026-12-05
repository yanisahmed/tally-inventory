import { getRequestConfig } from "next-intl/server";
import { cookies, headers } from "next/headers";

import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, matchLocale } from "./config";

/**
 * Resolves the active locale per request.
 *
 * Order: explicit cookie, then Accept-Language, then Bangla. Deliberately
 * not URL-prefixed: shop owners share links, and a locale path segment would
 * break shared receipts and statements.
 */
export default getRequestConfig(async () => {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);

  const fromCookie = cookieStore.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(fromCookie)
    ? fromCookie
    : matchLocale(headerStore.get("accept-language")) || DEFAULT_LOCALE;

  return {
    locale,
    timeZone: "Asia/Dhaka",
    messages: (await import(`../messages/${locale}.json`)).default,
  };
});