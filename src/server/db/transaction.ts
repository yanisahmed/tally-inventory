import mongoose, { type ClientSession } from "mongoose";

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
 * failure into a TransactionError so callers never see a half-applied state
 * described as success.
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
        if (!isRetryable(error) || attempts >= MAX_ATTEMPTS) {
          throw error;
        }
        logger.warn("db.transaction_retry", { attempt: attempts, error });
      }
    }

    throw new TransactionError("Transaction exhausted its retry budget");
  } catch (error) {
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
  return candidate.code === 112 || candidate.code === 24;
}