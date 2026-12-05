import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Opaque tokens for sessions and password resets.
 *
 * Only the SHA-256 hash is persisted: a leaked database dump cannot be
 * replayed as a login, and a reset link cannot be reconstructed from it.
 * Tokens are high-entropy random values, so a fast hash is the right tool —
 * a slow KDF here would only add latency to every request.
 */

export function generateOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Constant-time comparison for secrets that arrive as plain strings. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}
