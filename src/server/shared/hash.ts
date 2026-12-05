import { createHash } from "node:crypto";

import type { Types } from "mongoose";

/**
 * Canonical request hashing.
 *
 * Idempotency compares two requests for *content* equality, not byte equality:
 * the same logical request may serialise its keys in a different order or
 * carry a `Date` where the first attempt carried a string. This produces a
 * stable digest over the meaningful values so a genuine retry matches and a
 * different request under the same key is caught.
 */

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  // An ObjectId (or anything exposing toHexString) reduces to its hex string.
  const maybeObjectId = value as { toHexString?: () => string };
  if (typeof maybeObjectId.toHexString === "function") {
    return maybeObjectId.toHexString();
  }

  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }

  const source = value as Record<string, unknown>;
  const ordered: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) {
    if (source[key] !== undefined) {
      ordered[key] = canonicalize(source[key]);
    }
  }
  return ordered;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function hashRequest(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

/** Re-exported for callers that only need an id from a string. */
export function hashString(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export type { Types };
