import mongoose from "mongoose";

import { dbConnect, dbDisconnect } from "../src/server/db/mongoose";
import { logger } from "../src/server/shared/logger";

/**
 * Creates every declared index and fails loudly on a mismatch.
 *
 * `autoIndex` is disabled in the connection layer, which is the right call
 * for production (index builds on every boot are expensive and can surprise
 * a live cluster). The trade-off is that indexes must be applied
 * deliberately — this script and CI do that.
 *
 * Models are imported as a side effect so they are registered before we ask
 * Mongoose for their list. Without these imports `modelNames()` is empty and
 * the script quietly creates nothing.
 */

import "../src/server/modules/auth/user.model";
import "../src/server/modules/auth/session.model";
import "../src/server/modules/business/business.model";
import "../src/server/modules/business/membership.model";
import "../src/server/modules/platform/counter.model";
import "../src/server/modules/platform/idempotencyKey.model";
import "../src/server/modules/platform/auditLog.model";
import "../src/server/modules/inventory/product.model";
import "../src/server/modules/inventory/stockMovement.model";
import "../src/server/modules/ledger/ledgerEntry.model";

/** Unique constraints the financial rules depend on being present. */
const UNIQUE_CONSTRAINTS: Array<{ collection: string; indexes: string[] }> = [
  { collection: "users", indexes: ["phoneNormalized_1"] },
  { collection: "sessions", indexes: ["tokenHash_1"] },
  { collection: "business_memberships", indexes: ["businessId_1_userId_1"] },
  { collection: "products", indexes: ["businessId_1_sku_1"] },
  // The concurrency guard for per-party ledger posting.
  { collection: "ledger_entries", indexes: ["businessId_1_partyType_1_partyId_1_sequence_1"] },
  // Exactly-once posting for financial writes.
  { collection: "idempotency_keys", indexes: ["businessId_1_key_1"] },
  // One sequence per business per document kind.
  { collection: "counters", indexes: ["businessId_1_name_1"] },
  { collection: "sales", indexes: ["businessId_1_saleNumber_1"] },
  { collection: "purchases", indexes: ["businessId_1_purchaseNumber_1"] },
  { collection: "payments", indexes: ["businessId_1_idempotencyKey_1"] },
];

async function createDeclaredIndexes(): Promise<number> {
  const names = mongoose.modelNames().sort();
  let failures = 0;

  for (const name of names) {
    const model = mongoose.model(name);
    try {
      await model.createIndexes();
      const existing = await model.collection.indexes();
      logger.info("indexes.model", {
        model: name,
        collection: model.collection.collectionName,
        indexes: existing.map((index) => index.name),
      });
    } catch (error) {
      failures += 1;
      logger.error("indexes.failure", { model: name, error });
    }
  }

  return failures;
}

/** Verifies the unique constraints the business rules rely on. */
async function verifyUniqueConstraints(): Promise<number> {
  const db = mongoose.connection.db;
  if (!db) {
    logger.error("indexes.no_database_handle");
    return 1;
  }

  let missing = 0;

  for (const check of UNIQUE_CONSTRAINTS) {
    const exists = await db.listCollections({ name: check.collection }).hasNext();
    if (!exists) {
      // Collections appear with their first document; a fresh database is
      // not an error, just something to re-check after seeding.
      logger.warn("indexes.collection_absent", { collection: check.collection });
      continue;
    }

    const indexNames = new Set((await db.collection(check.collection).indexes()).map((i) => i.name));

    for (const expected of check.indexes) {
      if (!indexNames.has(expected)) {
        missing += 1;
        logger.error("indexes.missing_unique", { collection: check.collection, expected });
      }
    }
  }

  return missing;
}

async function main(): Promise<void> {
  await dbConnect();
  logger.info("indexes.start", { database: mongoose.connection.name });

  const failures = await createDeclaredIndexes();
  const missing = await verifyUniqueConstraints();

  await dbDisconnect();

  if (failures > 0 || missing > 0) {
    logger.error("indexes.failed", { failures, missingUniqueConstraints: missing });
    process.exitCode = 1;
    return;
  }

  logger.info("indexes.done");
}

void main();
