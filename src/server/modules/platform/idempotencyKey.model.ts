import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Idempotency keys.
 *
 * On a flaky 3G connection a shop owner taps "Save sale" twice, or the client
 * retries a request whose response was lost. The key makes the retry return
 * the original response instead of posting a second sale. The stored response
 * is replayed verbatim, so the client cannot tell the difference.
 *
 * TTL is 7 days: long enough to cover a retry storm, short enough that the
 * collection stays small.
 */

export interface IdempotencyKeyDoc {
  _id: mongoose.Types.ObjectId;
  businessId: mongoose.Types.ObjectId;
  key: string;
  endpoint: string;
  /** Hash of the request body; a different body under the same key is a conflict. */
  requestHash: string;
  responseStatus: number;
  responseBody: unknown;
  createdAt: Date;
  updatedAt: Date;
}

const idempotencyKeySchema = new mongoose.Schema<IdempotencyKeyDoc>(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    endpoint: { type: String, required: true },
    requestHash: { type: String, required: true },
    responseStatus: { type: Number, required: true },
    // Mixed: the stored body is an opaque snapshot of whatever the endpoint
    // returned, so it is not worth modelling as a typed subdocument.
    responseBody: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true, collection: "idempotency_keys" },
);

// The same key may be reused across different endpoints without colliding.
idempotencyKeySchema.index({ businessId: 1, key: 1 }, { unique: true });

const SEVEN_DAYS_SECONDS = 60 * 60 * 24 * 7;
idempotencyKeySchema.index({ createdAt: 1 }, { expireAfterSeconds: SEVEN_DAYS_SECONDS });

export const IdempotencyKey = defineModel<IdempotencyKeyDoc>(
  "IdempotencyKey",
  idempotencyKeySchema,
  "idempotency_keys",
);
