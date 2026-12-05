import mongoose, { type ClientSession } from "mongoose";

import { AppError } from "../shared/errors";
import { logger } from "../shared/logger";

/**
 * Transaction helper.
 *
 * Every financial posting must run as one atomic unit: the document, its
 * stock movements, ledger entries, payment and audit record either all land
 * or none do. A partially applied sale corrupts stock and balances in ways
 * that are painful to detect later, so this is non-negotiable.
 */

const MAX_ATTEMPTS = 3;

export class TransactionError extends Error {
  constructor(message: string, options: { cause?: unknown } = {}) {
    super(message, { cause: options.cause });
    this.name = "TransactionError";
  }
}

type SessionWork<T> = (session: ClientSession) => Promise<T>;

/**
 * Runs `work` inside a transaction and returns its result.
 *
 * `withTransaction` retries on transient errors itself; the outer loop adds
 * a bounded retry for the (unlikely) case it gives up, and converts any
 * unexpected failure into a TransactionError so callers never see a
 * half-applied state described as success.
 *
 * A deliberate `AppError` (insufficient stock, not-found, idempotency
 * conflict) is a *business outcome*, not a transaction failure: it is
 * rethrown untouched so the HTTP layer maps the correct status, and it is
 * never retried — retrying "not enough stock" would only repeat it.
 */
export async function withTransaction<T>(work: SessionWork<T>): Promise<T> {
  const session = await mongoose.startSession();

  try {
    let result: T | undefined;
    let attempts = 0;

    while (attempts < MAX_ATTEMPTS) {
      attempts += 1;
      try {
        await session.withTransaction(
          async () => {
            result = await work(session);
          },
          {
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" },
            maxCommitTimeMS: 20_000,
          },
        );

        return result as T;
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        if (!isRetryable(error) || attempts >= MAX_ATTEMPTS) {
          throw error;
        }
        logger.warn("db.transaction_retry", { attempt: attempts, error });
      }
    }

    throw new TransactionError("Transaction exhausted its retry budget");
  } catch (error) {
    // A business rejection is expected, not an error worth logging at `error`.
    if (error instanceof AppError) {
      throw error;
    }
    logger.error("db.transaction_failed", { error });
    throw error instanceof TransactionError
      ? error
      : new TransactionError("Transaction failed and was rolled back", { cause: error });
  } finally {
    await session.endSession();
  }
}

function isRetryable(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { code?: number; errorLabels?: string[]; hasErrorLabel?: (l: string) => boolean };

  if (
    Array.isArray(candidate.errorLabels) &&
    (candidate.errorLabels.includes("TransientTransactionError") ||
      candidate.errorLabels.includes("UnknownTransactionCommitResult"))
  ) {
    return true;
  }

  // WriteConflict / LockTimeout
  if (candidate.code === 112 || candidate.code === 24) {
    return true;
  }

  /**
   * Duplicate key (11000).
   *
   * Two concurrent transactions can both pass an "does this row exist?" check
   * and then race to insert the same uniquely-keyed row — a counter increment,
   * or an idempotency record. The loser gets 11000 and its transaction is
   * aborted; retrying makes it re-read the now-committed row and take the
   * "already exists" path instead of failing the caller. This only applies
   * inside a transaction, where the retry re-reads fresh state; callers that
   * must surface a duplicate (e.g. registration) check for the row first and
   * throw before ever opening a transaction.
   */
  return candidate.code === 11000;
}