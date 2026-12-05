import "server-only";

import { env } from "@/server/shared/env";
import { errors } from "@/server/shared/errors";
import { logger } from "@/server/shared/logger";

/**
 * Rate limiting.
 *
 * Financial and credential endpoints must not be brute-forceable. Upstash
 * Redis is used when configured, because a serverless deployment runs many
 * isolated instances and an in-process counter would be trivially bypassed by
 * hitting a different instance. Without Redis the in-memory fallback still
 * protects a single-instance dev server, and a warning is emitted so a
 * production deployment is never silently unprotected.
 */

export interface RateLimitRule {
  /** Bucket name; also the Redis key prefix. */
  name: string;
  /** Window length in seconds. */
  windowSeconds: number;
  /** Requests permitted per window. */
  limit: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/** Named policies from the plan's security table. */
export const RATE_LIMITS = {
  login: { name: "login", windowSeconds: 900, limit: 5 },
  register: { name: "register", windowSeconds: 3600, limit: 3 },
  passwordReset: { name: "password-reset", windowSeconds: 3600, limit: 3 },
  financialWrite: { name: "financial-write", windowSeconds: 60, limit: 60 },
} as const satisfies Record<string, RateLimitRule>;

type Hit = { count: number; resetAt: number };

const memoryStore = new Map<string, Hit>();

function pruneMemoryStore(now: number): void {
  for (const [key, hit] of memoryStore) {
    if (hit.resetAt <= now) {
      memoryStore.delete(key);
    }
  }
}

function checkMemory(key: string, rule: RateLimitRule): RateLimitResult {
  const now = Date.now();
  // Keep the map from growing without bound in a long-lived process.
  if (memoryStore.size > 10_000) {
    pruneMemoryStore(now);
  }

  const existing = memoryStore.get(key);

  if (!existing || existing.resetAt <= now) {
    memoryStore.set(key, { count: 1, resetAt: now + rule.windowSeconds * 1000 });
    return { allowed: true, remaining: rule.limit - 1, retryAfterSeconds: 0 };
  }

  existing.count += 1;

  if (existing.count > rule.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  return {
    allowed: true,
    remaining: rule.limit - existing.count,
    retryAfterSeconds: 0,
  };
}

type UpstashResponse = Array<{ result?: number; error?: string }>;

async function checkUpstash(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  const url = env.UPSTASH_REDIS_REST_URL!;
  const token = env.UPSTASH_REDIS_REST_TOKEN!;

  // Fixed window: INCR the counter, then set its expiry on the first hit.
  const response = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      ["INCR", key],
      ["EXPIRE", key, String(rule.windowSeconds), "NX"],
      ["TTL", key],
    ]),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Rate limit backend responded ${response.status}`);
  }

  const payload = (await response.json()) as UpstashResponse;
  const count = Number(payload[0]?.result ?? 0);
  const ttl = Number(payload[2]?.result ?? rule.windowSeconds);

  if (count > rule.limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds: ttl > 0 ? ttl : rule.windowSeconds };
  }

  return { allowed: true, remaining: Math.max(0, rule.limit - count), retryAfterSeconds: 0 };
}

/**
 * Counts one attempt against a rule for the given identifier.
 *
 * Identifier should combine the subject and source where both matter, e.g.
 * `login:${ip}:${phoneNormalized}`, so one attacker cannot lock out every
 * user of a shared office IP, and cannot rotate IPs to grind one account.
 */
export async function consumeRateLimit(
  rule: RateLimitRule,
  identifier: string,
): Promise<RateLimitResult> {
  const key = `ratelimit:${rule.name}:${identifier}`;

  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      return await checkUpstash(key, rule);
    } catch (error) {
      // Never let a limiter outage take down login. Log loudly and allow, so
      // availability wins over throttling during a partial outage.
      logger.error("ratelimit.backend_failed", { rule: rule.name, error });
      return { allowed: true, remaining: rule.limit, retryAfterSeconds: 0 };
    }
  }

  if (env.isProduction) {
    logger.warn("ratelimit.memory_fallback_in_production", {
      rule: rule.name,
      detail:
        "UPSTASH_REDIS_REST_URL is unset; rate limiting is per-instance and can be bypassed by hitting another instance.",
    });
  }

  return checkMemory(key, rule);
}

/** Throws a 429 AppError when the rule is exceeded. */
export async function enforceRateLimit(
  rule: RateLimitRule,
  identifier: string,
): Promise<void> {
  const result = await consumeRateLimit(rule, identifier);

  if (!result.allowed) {
    throw errors.rateLimited(result.retryAfterSeconds);
  }
}

/** Test-only reset of the in-memory store. */
export function resetMemoryRateLimits(): void {
  memoryStore.clear();
}
