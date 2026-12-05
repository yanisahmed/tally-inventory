import { NextResponse } from "next/server";

import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from "@/i18n/config";

/**
 * POST /api/locale
 *
 * Sets the locale cookie server-side and returns to the referring page.
 *
 * A server round-trip rather than `document.cookie`: the cookie write stays in
 * one place, works after a graceful redirect, and keeps the client component
 * free of direct document mutation.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const form = await request.formData().catch(() => null);
  const requested = String(form?.get("locale") ?? "");
  const locale: Locale = isLocale(requested) ? requested : DEFAULT_LOCALE;

  const referer = request.headers.get("referer");
  // Only follow a same-origin referer; anything else falls back to home.
  const target = referer && sameOrigin(referer, request.url) ? referer : new URL("/", request.url).toString();

  const response = NextResponse.redirect(target, { status: 303 });

  response.cookies.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: false,
  });

  return response;
}

function sameOrigin(candidate: string, base: string): boolean {
  try {
    return new URL(candidate).origin === new URL(base).origin;
  } catch {
    return false;
  }
}