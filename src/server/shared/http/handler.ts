import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { ZodType } from "zod";

import { errors } from "../errors";
import { logger } from "../logger";
import { errorResponse } from "./respond";

export type RequestContext = {
  requestId: string;
  request: NextRequest;
  ip: string;
  userAgent: string;
};

export type HandlerOptions = {
  /**
   * Rejects non-JSON bodies before the handler runs. Set false for endpoints
   * that accept no body (e.g. logout, void).
   */
  requireJson?: boolean;
};

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]!.trim();
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}

/**
 * Wraps a route handler with a request id, error mapping and logging.
 *
 * Route handlers stay thin: parse, delegate to a service, respond. Any throw
 * is converted to a structured response here.
 *
 * The wrapper is generic over the second argument so a dynamic route can still
 * read its params (`{ params }`) without every other handler paying for it.
 */
export function handler<TExtra extends unknown[] = []>(
  fn: (ctx: RequestContext, ...extra: TExtra) => Promise<Response>,
  options: HandlerOptions = {},
): (request: NextRequest, ...extra: TExtra) => Promise<Response> {
  const { requireJson = true } = options;

  return async (request: NextRequest, ...extra: TExtra): Promise<Response> => {
    const requestId = randomUUID();
    const startedAt = Date.now();

    const ctx: RequestContext = {
      requestId,
      request,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") ?? "unknown",
    };

    try {
      if (requireJson && isMutating(request.method)) {
        assertJsonContentType(request);
      }

      const response = await fn(ctx, ...extra);
      response.headers.set("x-request-id", requestId);

      logger.info("request.completed", {
        requestId,
        method: request.method,
        path: request.nextUrl.pathname,
        status: response.status,
        durationMs: Date.now() - startedAt,
      });

      return response;
    } catch (error) {
      const response = errorResponse(error, requestId);
      response.headers.set("x-request-id", requestId);

      logger.info("request.completed", {
        requestId,
        method: request.method,
        path: request.nextUrl.pathname,
        status: response.status,
        durationMs: Date.now() - startedAt,
      });

      return response;
    }
  };
}

function isMutating(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

/**
 * Requiring a JSON content type is a cheap CSRF mitigation: a cross-origin
 * HTML form cannot set it without a CORS preflight.
 */
function assertJsonContentType(request: NextRequest): void {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw errors.validation("Content-Type must be application/json");
  }
}

/** Parses and validates a JSON body, converting Zod issues to field errors. */
export async function parseJson<T>(request: NextRequest, schema: ZodType<T>): Promise<T> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    throw errors.validation("Request body must be valid JSON");
  }

  return parseInput(payload, schema);
}

/** Validates an already-decoded value (query params, route params). */
export function parseInput<T>(payload: unknown, schema: ZodType<T>): T {
  const result = schema.safeParse(payload);

  if (result.success) {
    return result.data;
  }

  const fields: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    (fields[key] ??= []).push(issue.message);
  }

  throw errors.validation("Please correct the highlighted fields", fields);
}

/** Reads the Idempotency-Key header, required on financial POSTs. */
export function requireIdempotencyKey(request: NextRequest): string {
  const key = request.headers.get("idempotency-key")?.trim();

  if (!key) {
    throw errors.validation(
      "An Idempotency-Key header is required for this request",
      { "Idempotency-Key": ["Missing Idempotency-Key header"] },
    );
  }

  if (key.length < 8 || key.length > 200) {
    throw errors.validation("Idempotency-Key must be between 8 and 200 characters", {
      "Idempotency-Key": ["Invalid length"],
    });
  }

  return key;
}

export function optionalIdempotencyKey(request: NextRequest): string | undefined {
  const key = request.headers.get("idempotency-key")?.trim();
  return key && key.length >= 8 ? key : undefined;
}