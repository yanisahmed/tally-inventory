import { NextResponse } from "next/server";

import { ERROR_CODES, isAppError, type ErrorCode, type FieldErrors } from "../errors";
import { logger } from "../logger";

export type ApiSuccess<T> = { data: T; meta?: Record<string, unknown> };

export type ApiFailure = {
  error: {
    code: ErrorCode;
    message: string;
    fields?: FieldErrors;
    requestId: string;
  };
};

export function ok<T>(data: T, meta?: Record<string, unknown>, init?: ResponseInit): NextResponse {
  const body: ApiSuccess<T> = meta === undefined ? { data } : { data, meta };
  return NextResponse.json(body, { status: 200, ...init });
}

export function created<T>(data: T, meta?: Record<string, unknown>): NextResponse {
  const body: ApiSuccess<T> = meta === undefined ? { data } : { data, meta };
  return NextResponse.json(body, { status: 201 });
}

export function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

function failure(
  status: number,
  code: ErrorCode,
  message: string,
  requestId: string,
  fields?: FieldErrors,
): NextResponse {
  const body: ApiFailure = { error: { code, message, requestId } };
  if (fields) {
    body.error.fields = fields;
  }
  return NextResponse.json(body, { status });
}

/**
 * Converts anything thrown inside a route handler into a safe response.
 *
 * Unknown errors are logged with full detail and reported to the client as a
 * generic 500 carrying only the requestId, so support can correlate without
 * the response disclosing internals.
 */
export function errorResponse(error: unknown, requestId: string): NextResponse {
  if (isAppError(error)) {
    logger.warn("request.failed", {
      requestId,
      code: error.code,
      message: error.message,
      context: error.context,
    });

    const response = failure(error.status, error.code, error.message, requestId, error.fields);

    // Tell a well-behaved client when it may retry, per RFC 9110.
    if (error.code === ERROR_CODES.RATE_LIMITED) {
      const retryAfter = error.context?.retryAfterSeconds;
      response.headers.set("retry-after", String(typeof retryAfter === "number" ? retryAfter : 60));
    }

    return response;
  }

  logger.error("request.unhandled", { requestId, error });

  return failure(
    500,
    ERROR_CODES.INTERNAL,
    "Something went wrong. Please try again.",
    requestId,
  );
}