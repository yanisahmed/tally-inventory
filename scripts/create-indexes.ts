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
import "../src/server/modules/inventory/category.model";
import "../src/server/modules/inventory/stockMovement.model";
import "../src/server/modules/ledger/ledgerEntry.model";

/** Unique constraints the financial rules depend on being present. */
const UNIQUE_CONSTRAINTS: Array<{ collection: string; indexes: string[] }> = [
  { collection: "users", indexes: ["phoneNormalized_1"] },
  { collection: "sessions", indexes: ["tokenHash_1"] },
  { collection: "business_memberships", indexes: ["businessId_1_userId_1"] },
  { collection: "products", indexes: ["businessId_1_sku_1", "businessId_1_barcode_1"] },
  { collection: "categories", indexes: ["businessId_1_name_1"] },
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
      await reconcileChangedIndexes(model);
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

/**
 * Drops a declared index whose on-disk definition has since changed.
 *
 * MongoDB refuses to change an existing index in place — it fails with "an
 * existing index has the same name as the requested index" and leaves the old
 * one serving. Since `autoIndex` is off in production, a schema change to an
 * index would otherwise never take effect on a live database.
 *
 * The comparison is by key + options, ignoring the version field Mongo adds.
 * `_id_` is never touched. A drop only happens when the spec genuinely
 * differs, so a normal run makes no changes.
 */
async function reconcileChangedIndexes(model: {
  schema: { indexes(): Array<[Record<string, unknown>, { name?: string } & Record<string, unknown>]> };
  collection: {
    collectionName: string;
    indexes(): Promise<Array<Record<string, unknown>>>;
    dropIndex(name: string): Promise<unknown>;
  };
}): Promise<void> {
  const declared = model.schema.indexes();
  const existing = await model.collection.indexes();

  for (const [spec, options] of declared) {
    const name = options?.name ?? defaultIndexName(spec);

    const onDisk = existing.find((index) => index.name === name);
    if (!onDisk) {
      continue;
    }

    const wanted = normaliseIndex({ key: spec as Record<string, unknown>, ...(options ?? {}) });
    const current = normaliseIndex(onDisk as Record<string, unknown>);

    if (!indexSpecEquals(wanted, current)) {
      logger.warn("indexes.recreating_changed_index", {
        collection: model.collection.collectionName,
        name,
        was: current,
        now: wanted,
      });
      await model.collection.dropIndex(name);
    }
  }
}

/**
 * Strips metadata that is not part of the desired definition before comparing.
 *
 * `name` is excluded because Mongoose generates it from the key rather than
 * storing it in the schema options, so one side would otherwise always have it
 * and the other not — meaning every index would look changed on every run.
 * `v` and `ns` are server-added. The comparison is therefore key + real
 * options, which is exactly what a createIndex would apply.
 */
function normaliseIndex(index: Record<string, unknown>): Record<string, unknown> {
  const { name: _name, v: _v, ns: _ns, ...rest } = index;
  void _name;
  void _v;
  void _ns;
  return rest;
}

/** Mongo's default index name, e.g. { a: 1, b: -1 } -> "a_1_b_-1". */
function defaultIndexName(spec: Record<string, unknown>): string {
  return Object.entries(spec)
    .map(([field, direction]) => `${field}_${direction}`)
    .join("_");
}

function indexSpecEquals(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return stableStringify(a) === stableStringify(b);
}

/** JSON with object keys sorted, so key order never causes a false difference. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`).join(",")}}`;
  }
  return JSON.stringify(value);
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
