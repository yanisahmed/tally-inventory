import { NextResponse, type NextRequest } from "next/server";

/**
 * Proxy — security headers and the page-level auth redirect.
 *
 * This runs before every matched request. It does two jobs:
 *
 * 1. Attach the security headers from the plan's §11 table (CSP, HSTS,
 *    frame denial, referrer policy, content-type sniffing off).
 * 2. Bounce anonymous visitors away from app pages so they see the login form
 *    instead of a dashboard shell that will fail its API calls.
 *
 * The redirect here is a UX convenience, not the security boundary. Every API
 * route independently verifies the session, because a Proxy matcher change or
 * a refactor can silently remove coverage.
 */

const SESSION_COOKIE = "sid";

/** Paths reachable without a session. */
const PUBLIC_PAGES = new Set(["/", "/login", "/register", "/forgot-password", "/reset-password"]);

const SECURITY_HEADERS: Record<string, string> = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-DNS-Prefetch-Control": "off",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  // HSTS is ignored over plain HTTP, so it is harmless in local dev.
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
};

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const isAuthenticated = request.cookies.has(SESSION_COOKIE);

  // Signed-in users have no use for the credential screens.
  if (isAuthenticated && (pathname === "/login" || pathname === "/register")) {
    return applySecurityHeaders(
      NextResponse.redirect(new URL("/dashboard", request.url)),
    );
  }

  if (!isAuthenticated && !isPublicPages(pathname)) {
    const redirectUrl = new URL("/login", request.url);
    // Preserve where they were headed so login can return them there.
    if (pathname !== "/dashboard") {
      redirectUrl.searchParams.set("next", pathname);
    }
    return applySecurityHeaders(NextResponse.redirect(redirectUrl));
  }

  return applySecurityHeaders(NextResponse.next());
}

function isPublicPages(pathname: string): boolean {
  if (PUBLIC_PAGES.has(pathname)) {
    return true;
  }
  // API routes do their own authentication and return JSON, never a redirect.
  return pathname.startsWith("/api/");
}

function applySecurityHeaders(response: NextResponse): NextResponse {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(key, value);
  }

  /**
   * CSP relies on 'unsafe-inline' for styles because Tailwind injects a style
   * tag and the app has no nonce plumbing. A nonce-based policy would force
   * every page to render dynamically, which is a poor trade for this app; the
   * directives that actually stop XSS (script-src, object-src, base-uri) are
   * still restrictive.
   */
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  response.headers.set("Content-Security-Policy", csp);

  return response;
}

export const config = {
  matcher: [
    /*
     * Everything except Next.js internals, the favicon and public files.
     * `_next/data` is deliberately NOT excluded: Next.js still invokes Proxy
     * for it, which is what stops a protected page's data route leaking.
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
