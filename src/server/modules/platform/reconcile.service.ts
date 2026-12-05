import "server-only";

import { Types } from "mongoose";

import { Product } from "@/server/modules/inventory/product.model";
import { StockMovement } from "@/server/modules/inventory/stockMovement.model";
import { LedgerEntry } from "@/server/modules/ledger/ledgerEntry.model";

/**
 * Cache reconciliation.
 *
 * The caches this project keeps — `products.stockMilli` and each ledger
 * entry's `balanceAfterPaisa` — are fast lookups over append-only ledgers.
 * Caches drift exactly when something is wrong, so these functions assert the
 * ledgers back them up. The CLI script and the test suite share this code, so
 * "detects a corrupted cache" is proven by the same logic that runs in
 * production, not a separate reimplementation.
 */

export interface StockDrift {
  businessId: string;
  productId: string;
  name: string;
  cachedMilli: number;
  ledgerMilli: number;
}

export interface LedgerDrift {
  businessId: string;
  partyType: string;
  partyId: string;
  cachedPaisa: number;
  ledgerPaisa: number;
}

/** `product.stockMilli` must equal the sum of that product's movements. */
export async function findStockDrift(
  businessId?: string,
): Promise<StockDrift[]> {
  const match = businessId ? { businessId: asObjectId(businessId) } : {};

  const ledgerSums = await StockMovement.aggregate<{
    _id: { businessId: unknown; productId: unknown };
    total: number;
  }>([
    { $match: match },
    {
      $group: {
        _id: { businessId: "$businessId", productId: "$productId" },
        total: { $sum: "$qtyMilli" },
      },
    },
  ]);

  const ledgerByProduct = new Map(
    ledgerSums.map((row) => [
      `${String(row._id.businessId)}:${String(row._id.productId)}`,
      row.total,
    ]),
  );

  const products = await Product.find(businessId ? { businessId: asObjectId(businessId) } : {})
    .select("_id businessId name stockMilli")
    .lean();

  const drift: StockDrift[] = [];

  for (const product of products) {
    const key = `${String(product.businessId)}:${String(product._id)}`;
    const ledgerMilli = ledgerByProduct.get(key) ?? 0;
    if (ledgerMilli !== product.stockMilli) {
      drift.push({
        businessId: String(product.businessId),
        productId: String(product._id),
        name: product.name,
        cachedMilli: product.stockMilli,
        ledgerMilli,
      });
    }
    ledgerByProduct.delete(key);
  }

  // Movements whose product row is gone would be invisible above; report them.
  for (const [key, ledgerMilli] of ledgerByProduct) {
    if (ledgerMilli !== 0) {
      const [movementBusinessId, productId] = key.split(":");
      drift.push({
        businessId: movementBusinessId ?? "unknown",
        productId: productId ?? key,
        name: "(missing product)",
        cachedMilli: 0,
        ledgerMilli,
      });
    }
  }

  return drift;
}

/** Each party's last `balanceAfterPaisa` must equal Σ its signed amounts. */
export async function findLedgerDrift(businessId?: string): Promise<LedgerDrift[]> {
  const match = businessId ? { businessId: asObjectId(businessId) } : {};

  const sums = await LedgerEntry.aggregate<{
    _id: { businessId: unknown; partyType: string; partyId: unknown };
    total: number;
  }>([
    { $match: match },
    {
      $group: {
        _id: {
          businessId: "$businessId",
          partyType: "$partyType",
          partyId: "$partyId",
        },
        total: { $sum: "$amountPaisa" },
      },
    },
  ]);

  const lastEntries = await LedgerEntry.aggregate<{
    _id: { businessId: unknown; partyType: string; partyId: unknown };
    balanceAfterPaisa: number;
  }>([
    { $match: match },
    { $sort: { sequence: 1 } },
    {
      $group: {
        _id: {
          businessId: "$businessId",
          partyType: "$partyType",
          partyId: "$partyId",
        },
        balanceAfterPaisa: { $last: "$balanceAfterPaisa" },
      },
    },
  ]);

  const balanceByParty = new Map(
    lastEntries.map((row) => [
      `${String(row._id.businessId)}:${row._id.partyType}:${String(row._id.partyId)}`,
      row.balanceAfterPaisa,
    ]),
  );

  const drift: LedgerDrift[] = [];

  for (const sum of sums) {
    const key = `${String(sum._id.businessId)}:${sum._id.partyType}:${String(sum._id.partyId)}`;
    const cachedPaisa = balanceByParty.get(key) ?? 0;
    if (cachedPaisa !== sum.total) {
      drift.push({
        businessId: String(sum._id.businessId),
        partyType: sum._id.partyType,
        partyId: String(sum._id.partyId),
        cachedPaisa,
        ledgerPaisa: sum.total,
      });
    }
  }

  return drift;
}

function asObjectId(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}
