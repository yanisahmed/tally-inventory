/**
 * Application error taxonomy.
 *
 * Services throw AppError; the HTTP layer maps it to a status and a stable
 * machine-readable code. Messages are user-safe and already localized at the
 * transport edge, so nothing internal (stack, query, driver text) leaks.
 */

export const ERROR_CODES = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  INSUFFICIENT_STOCK: "INSUFFICIENT_STOCK",
  AMOUNT_EXCEEDS_OUTSTANDING: "AMOUNT_EXCEEDS_OUTSTANDING",
  ALLOCATION_MISMATCH: "ALLOCATION_MISMATCH",
  CUSTOMER_REQUIRED_FOR_CREDIT: "CUSTOMER_REQUIRED_FOR_CREDIT",
  BUSINESS_RULE_VIOLATION: "BUSINESS_RULE_VIOLATION",
  IDEMPOTENCY_CONFLICT: "IDEMPOTENCY_CONFLICT",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INSUFFICIENT_STOCK: 422,
  AMOUNT_EXCEEDS_OUTSTANDING: 422,
  ALLOCATION_MISMATCH: 422,
  CUSTOMER_REQUIRED_FOR_CREDIT: 422,
  BUSINESS_RULE_VIOLATION: 422,
  IDEMPOTENCY_CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export type FieldErrors = Record<string, string[]>;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: FieldErrors;
  /** Extra context for logs only; never serialized to the client. */
  readonly context?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    options: { fields?: FieldErrors; context?: Record<string, unknown>; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.fields = options.fields;
    this.context = options.context;
  }
}

export const errors = {
  validation: (message = "Invalid request", fields?: FieldErrors) =>
    new AppError(ERROR_CODES.VALIDATION_ERROR, message, { fields }),

  unauthenticated: (message = "You need to sign in") =>
    new AppError(ERROR_CODES.UNAUTHENTICATED, message),

  forbidden: (message = "You do not have access to this resource") =>
    new AppError(ERROR_CODES.FORBIDDEN, message),

  /**
   * Used for resources that exist but belong to another business. Returning
   * 404 rather than 403 avoids confirming that a foreign id is real.
   */
  notFound: (message = "Not found") => new AppError(ERROR_CODES.NOT_FOUND, message),

  conflict: (message = "This conflicts with an existing record") =>
    new AppError(ERROR_CODES.CONFLICT, message),

  insufficientStock: (productName: string, availableMilli: number) =>
    new AppError(
      ERROR_CODES.INSUFFICIENT_STOCK,
      `Not enough stock for "${productName}". Available: ${availableMilli / 1000}.`,
      { context: { availableMilli } },
    ),

  amountExceedsOutstanding: (outstandingPaisa: number) =>
    new AppError(
      ERROR_CODES.AMOUNT_EXCEEDS_OUTSTANDING,
      `Amount exceeds the outstanding balance of ${outstandingPaisa / 100} BDT.`,
      { context: { outstandingPaisa } },
    ),

  allocationMismatch: (allocatedPaisa: number, amountPaisa: number) =>
    new AppError(
      ERROR_CODES.ALLOCATION_MISMATCH,
      `Allocations (${allocatedPaisa / 100}) do not sum to the payment amount (${amountPaisa / 100}).`,
      { context: { allocatedPaisa, amountPaisa } },
    ),

  businessRule: (message: string, fields?: FieldErrors) =>
    new AppError(ERROR_CODES.BUSINESS_RULE_VIOLATION, message, { fields }),

  /**
   * The same Idempotency-Key was reused with a different body. Replaying the
   * stored response would answer a request the client never made, so this is
   * an error the client must resolve rather than a transparent retry.
   */
  idempotencyConflict: () =>
    new AppError(
      ERROR_CODES.IDEMPOTENCY_CONFLICT,
      "This request key was already used with different content.",
    ),

  rateLimited: (retryAfterSeconds = 60) =>
    new AppError(ERROR_CODES.RATE_LIMITED, "Too many attempts. Please try again shortly.", {
      context: { retryAfterSeconds },
    }),

  internal: (message = "Something went wrong", cause?: unknown) =>
    new AppError(ERROR_CODES.INTERNAL, message, { cause }),
};

/** True for errors that are safe to expose verbatim. */
export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}