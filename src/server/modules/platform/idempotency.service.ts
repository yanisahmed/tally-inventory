import "server-only";

import type { ClientSession, Types } from "mongoose";

import { IdempotencyKey } from "./idempotencyKey.model";
import { errors } from "@/server/shared/errors";
import { hashRequest } from "@/server/shared/hash";
import { logger } from "@/server/shared/logger";

/**
 * Idempotency.
 *
 * On a flaky connection a shop owner taps "Save sale" twice, or a client
 * retries a request whose response was lost. Without a guard that posts the
 * sale twice. The client sends an `Idempotency-Key`; the first request stores
 * the response under `{businessId, key}`, and any later request with the same
 * key replays that stored response verbatim.
 *
 * The record is written **inside the same transaction** as the work, so a
 * rolled-back sale leaves no key behind to swallow the retry. Two concurrent
 * requests with the same key both try to insert; the unique index rejects the
 * loser, whose transaction retries and then finds the committed record.
 */

export interface StoredResponse {
  status: number;
  body: unknown;
}

export interface IdempotencyMeta {
  endpoint: string;
  requestBody: unknown;
}

export class IdempotencyReplayError<T> extends Error {
  constructor(readonly response: StoredResponse, readonly value: T) {
    super("Idempotent replay");
    this.name = "IdempotencyReplayError";
  }
}

export type IdempotentOutcome<T> =
  | { replayed: true; response: StoredResponse }
  | { replayed: false; value: T };

/**
 * Runs `work` exactly once per key.
 *
 * Returns the stored response when the key was seen before with identical
 * content. Reusing a key with a *different* body is a client bug that would
 * otherwise silently return the wrong answer, so it is a conflict.
 */
export async function withIdempotency<T>(
  params: {
    businessId: Types.ObjectId;
    userId: Types.ObjectId;
    key: string;
    endpoint: string;
    requestBody: unknown;
    /** Serialises the successful result into the stored HTTP response. */
    serialize: (value: T) => StoredResponse;
    work: (session: ClientSession) => Promise<T>;
  },
  session: ClientSession,
): Promise<IdempotentOutcome<T>> {
  const requestHash = hashRequest(params.requestBody);

  const existing = await IdempotencyKey.findOne(
    { businessId: params.businessId, key: params.key },
    null,
    { session },
  ).lean();

  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw errors.idempotencyConflict();
    }
    return {
      replayed: true,
      response: {
        status: existing.responseStatus,
        body: existing.responseBody,
      },
    };
  }

  const value = await params.work(session);
  const serialized = params.serialize(value);

  await IdempotencyKey.create(
    [
      {
        businessId: params.businessId,
        key: params.key,
        endpoint: params.endpoint,
        requestHash,
        responseStatus: serialized.status,
        responseBody: serialized.body,
      },
    ],
    { session },
  );

  logger.info("idempotency.recorded", { key: params.key, endpoint: params.endpoint });

  return { replayed: false, value };
}
