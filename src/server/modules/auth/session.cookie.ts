import "server-only";

import { cookies } from "next/headers";

import { env } from "@/server/shared/env";

/**
 * Session cookie handling.
 *
 * The cookie holds an opaque random token, never a user id or signed payload:
 * everything authoritative is looked up server-side, so revocation is
 * immediate. Attributes are fixed here so no route can weaken them by
 * accident — `httpOnly` (no JS access), `sameSite: lax` (CSRF defence),
 * `secure` outside development.
 */

export const SESSION_COOKIE = "sid";

/** 30 days, matching the sliding expiry on the session document. */
const SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const store = await cookies();

  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

/** Reads the raw session token from the incoming request cookies. */
export async function readSessionToken(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value || undefined;
}
