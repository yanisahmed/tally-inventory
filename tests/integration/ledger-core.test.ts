import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { dbConnect, dbDisconnect } from "@/server/db/mongoose";
import type { ScopeContext } from "@/server/db/scopedRepo";
import { withTransaction } from "@/server/db/transaction";
import { Product } from "@/server/modules/inventory/product.model";
import { StockMovement } from "@/server/modules/inventory/stockMovement.model";
import { adjustStock, applyStockChange, reverseStockMovements } from "@/server/modules/inventory/stock.service";
import { LedgerEntry } from "@/server/modules/ledger/ledgerEntry.model";
import {
  getPartyBalance,
  getPartyStatement,
  postLedgerEntry,
  reverseLedgerEntries,
} from "@/server/modules/ledger/ledger.service";
import { Counter } from "@/server/modules/platform/counter.model";
import { issueDocumentNumber, nextCounterValue } from "@/server/modules/platform/counter.service";
import { findLedgerDrift, findStockDrift } from "@/server/modules/platform/reconcile.service";
import { IdempotencyKey } from "@/server/modules/platform/idempotencyKey.model";
import { withIdempotency } from "@/server/modules/platform/idempotency.service";
import { hashRequest } from "@/server/shared/hash";

/**
 * Integration tests for the ledger and stock cores.
 *
 * These run against a real replica set: both cores depend on multi-document
 * transactions and on the atomic guards that only mean something under real
 * concurrency.
 */

const DATE = "2026-12-05";

function context(businessId?: mongoose.Types.ObjectId): ScopeContext {
  return {
    businessId: businessId ?? new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(),
  };
}

beforeAll(async () => {
  await dbConnect();
  for (const model of [Product, StockMovement, LedgerEntry, IdempotencyKey, Counter]) {
    await model.collection.drop().catch(() => undefined);
    await model.createIndexes();
  }
});

beforeEach(async () => {
  await Promise.all([
    Product.deleteMany({}),
    StockMovement.deleteMany({}),
    LedgerEntry.deleteMany({}),
    IdempotencyKey.deleteMany({}),
    Counter.deleteMany({}),
  ]);
});

afterAll(async () => {
  await Promise.all([
    Product.deleteMany({}),
    StockMovement.deleteMany({}),
    LedgerEntry.deleteMany({}),
    IdempotencyKey.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await dbDisconnect();
});

async function seedProduct(ctx: ScopeContext, overrides: Partial<{ stockMilli: number; avgCostPaisa: number }> = {}) {
  return Product.create({
    businessId: ctx.businessId,
    name: "চিনি",
    sku: `SKU-${new mongoose.Types.ObjectId().toString()}`,
    unit: "kg",
    costPricePaisa: 4500,
    sellingPricePaisa: 6000,
    stockMilli: overrides.stockMilli ?? 0,
    avgCostPaisa: overrides.avgCostPaisa ?? 0,
  });
}

describe("ledger service", () => {
  it("posts signed entries and reports the outstanding as their sum", async () => {
    const ctx = context();
    const partyId = new mongoose.Types.ObjectId();

    await withTransaction(async (session) => {
      await postLedgerEntry(
        {
          ctx,
          partyType: "customer",
          partyId,
          partyNameSnapshot: "রহিম",
          entryType: "opening",
          amountPaisa: 120_000,
          refType: "opening",
          businessDate: DATE,
        },
        session,
      );
      await postLedgerEntry(
        {
          ctx,
          partyType: "customer",
          partyId,
          partyNameSnapshot: "রহিম",
          entryType: "invoice",
          amountPaisa: 60_000,
          refType: "sale",
          businessDate: DATE,
        },
        session,
      );
      await postLedgerEntry(
        {
          ctx,
          partyType: "customer",
          partyId,
          partyNameSnapshot: "রহিম",
          entryType: "payment_received",
          amountPaisa: -50_000,
          refType: "payment",
          businessDate: DATE,
        },
        session,
      );
    });

    expect(await getPartyBalance(ctx, "customer", partyId)).toBe(130_000);
  });

  it("writes a running balance snapshot after each entry", async () => {
    const ctx = context();
    const partyId = new mongoose.Types.ObjectId();

    await withTransaction(async (session) => {
      await postLedgerEntry(
        { ctx, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "opening", amountPaisa: 100_000, refType: "opening", businessDate: DATE },
        session,
      );
      await postLedgerEntry(
        { ctx, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "invoice", amountPaisa: 40_000, refType: "sale", businessDate: DATE },
        session,
      );
    });

    const entries = await LedgerEntry.find({ businessId: ctx.businessId }).sort({ sequence: 1 }).lean();
    expect(entries.map((entry) => entry.balanceAfterPaisa)).toEqual([100_000, 140_000]);
    expect(entries.map((entry) => entry.sequence)).toEqual([1, 2]);
  });

  it("refuses an entry whose sign contradicts its type", async () => {
    const ctx = context();
    await expect(
      withTransaction(async (session) =>
        postLedgerEntry(
          { ctx, partyType: "customer", partyId: new mongoose.Types.ObjectId(), partyNameSnapshot: "x", entryType: "invoice", amountPaisa: -100, refType: "sale", businessDate: DATE },
          session,
        ),
      ),
    ).rejects.toThrow();
  });

  it("reverses a document without deleting its entries", async () => {
    const ctx = context();
    const partyId = new mongoose.Types.ObjectId();
    const refId = new mongoose.Types.ObjectId();

    await withTransaction(async (session) => {
      await postLedgerEntry(
        { ctx, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "invoice", amountPaisa: 75_000, refType: "sale", refId, businessDate: DATE },
        session,
      );
    });

    await withTransaction(async (session) => {
      await reverseLedgerEntries({ ctx, refType: "sale", refId, businessDate: DATE, reason: "voided" }, session);
    });

    // The original is still present; a reversal restores the balance to zero.
    expect(await LedgerEntry.countDocuments({ businessId: ctx.businessId })).toBe(2);
    expect(await getPartyBalance(ctx, "customer", partyId)).toBe(0);
  });

  it("carries a pre-window opening balance into a statement", async () => {
    const ctx = context();
    const partyId = new mongoose.Types.ObjectId();

    await withTransaction(async (session) => {
      await postLedgerEntry(
        { ctx, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "opening", amountPaisa: 200_000, refType: "opening", businessDate: "2026-11-01" },
        session,
      );
      await postLedgerEntry(
        { ctx, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "invoice", amountPaisa: 30_000, refType: "sale", businessDate: DATE },
        session,
      );
    });

    const statement = await getPartyStatement(ctx, "customer", partyId, { from: DATE });
    expect(statement.openingPaisa).toBe(200_000);
    expect(statement.entries).toHaveLength(1);
    expect(statement.entries[0]!.amountPaisa).toBe(30_000);
  });

  it("keeps two businesses' ledgers isolated", async () => {
    const a = context();
    const b = context();
    const partyId = new mongoose.Types.ObjectId();

    await withTransaction(async (session) => {
      await postLedgerEntry(
        { ctx: a, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "opening", amountPaisa: 500_000, refType: "opening", businessDate: DATE },
        session,
      );
    });

    expect(await getPartyBalance(a, "customer", partyId)).toBe(500_000);
    expect(await getPartyBalance(b, "customer", partyId)).toBe(0);
  });
});

describe("stock service", () => {
  it("moves the average cost on inbound and appends a movement", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 10_000, avgCostPaisa: 100 });

    await withTransaction(async (session) => {
      await applyStockChange(
        { ctx, productId: product._id, type: "purchase", qtyMilli: 10_000, unitCostPaisa: 200, refType: "purchase", businessDate: DATE, allowNegativeStock: false },
        session,
      );
    });

    const updated = await Product.findById(product._id).lean();
    expect(updated!.stockMilli).toBe(20_000);
    expect(updated!.avgCostPaisa).toBe(150);

    const movement = await StockMovement.findOne({ productId: product._id }).lean();
    expect(movement!.qtyMilli).toBe(10_000);
    expect(movement!.balanceQtyMilliAfter).toBe(20_000);
  });

  it("decrements on a sale without changing the average cost", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 50_000, avgCostPaisa: 95 });

    await withTransaction(async (session) => {
      await applyStockChange(
        { ctx, productId: product._id, type: "sale", qtyMilli: -3_000, unitCostPaisa: 95, refType: "sale", businessDate: DATE, allowNegativeStock: false },
        session,
      );
    });

    const updated = await Product.findById(product._id).lean();
    expect(updated!.stockMilli).toBe(47_000);
    expect(updated!.avgCostPaisa).toBe(95);
  });

  it("refuses to sell more than is in stock, naming the product", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 1_000, avgCostPaisa: 100 });

    await expect(
      withTransaction(async (session) =>
        applyStockChange(
          { ctx, productId: product._id, type: "sale", qtyMilli: -2_000, unitCostPaisa: 100, refType: "sale", businessDate: DATE, allowNegativeStock: false },
          session,
        ),
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });

    // The rejected sale must leave stock untouched.
    expect((await Product.findById(product._id).lean())!.stockMilli).toBe(1_000);
    expect(await StockMovement.countDocuments({ productId: product._id })).toBe(0);
  });

  it("allows negative stock only when the business opts in", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 0 });

    await withTransaction(async (session) => {
      await applyStockChange(
        { ctx, productId: product._id, type: "sale", qtyMilli: -2_000, unitCostPaisa: 100, refType: "sale", businessDate: DATE, allowNegativeStock: true },
        session,
      );
    });

    expect((await Product.findById(product._id).lean())!.stockMilli).toBe(-2_000);
  });

  it("commits exactly one of two concurrent sales of the last unit", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 1_000, avgCostPaisa: 100 });

    const sell = () =>
      withTransaction(async (session) =>
        applyStockChange(
          { ctx, productId: product._id, type: "sale", qtyMilli: -1_000, unitCostPaisa: 100, refType: "sale", businessDate: DATE, allowNegativeStock: false },
          session,
        ),
      );

    const results = await Promise.allSettled([sell(), sell()]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((await Product.findById(product._id).lean())!.stockMilli).toBe(0);
    expect(await StockMovement.countDocuments({ productId: product._id, type: "sale" })).toBe(1);
  });

  it("reverses a sale by appending an opposite movement", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 10_000, avgCostPaisa: 100 });
    const refId = new mongoose.Types.ObjectId();

    await withTransaction(async (session) => {
      await applyStockChange(
        { ctx, productId: product._id, type: "sale", qtyMilli: -4_000, unitCostPaisa: 100, refType: "sale", refId, businessDate: DATE, allowNegativeStock: false },
        session,
      );
    });
    await withTransaction(async (session) => {
      await reverseStockMovements({ ctx, refType: "sale", refId, businessDate: DATE, allowNegativeStock: false }, session);
    });

    expect((await Product.findById(product._id).lean())!.stockMilli).toBe(10_000);
    const movements = await StockMovement.find({ productId: product._id }).sort({ createdAt: 1 }).lean();
    expect(movements.map((movement) => movement.type)).toEqual(["sale", "sale_void"]);
  });

  it("values a positive adjustment at the current average, leaving it unchanged", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 10_000, avgCostPaisa: 250 });

    await withTransaction(async (session) => {
      await adjustStock(
        { ctx, productId: product._id, qtyMilli: 2_000, reason: "count_correction", businessDate: DATE, allowNegativeStock: false },
        session,
      );
    });

    const updated = await Product.findById(product._id).lean();
    expect(updated!.stockMilli).toBe(12_000);
    expect(updated!.avgCostPaisa).toBe(250);
    const movement = await StockMovement.findOne({ productId: product._id }).lean();
    expect(movement!.type).toBe("adjustment");
    expect(movement!.unitCostPaisa).toBe(250);
  });

  it("never mixes stock between businesses", async () => {
    const a = context();
    const b = context();
    const productA = await seedProduct(a, { stockMilli: 5_000 });
    await seedProduct(b, { stockMilli: 5_000 });

    await expect(
      withTransaction(async (session) =>
        applyStockChange(
          { ctx: b, productId: productA._id, type: "sale", qtyMilli: -1_000, unitCostPaisa: 0, refType: "sale", businessDate: DATE, allowNegativeStock: false },
          session,
        ),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect((await Product.findById(productA._id).lean())!.stockMilli).toBe(5_000);
  });
});

describe("counters", () => {
  it("hands out strictly increasing numbers", async () => {
    const ctx = context();
    const first = await withTransaction((session) => nextCounterValue(ctx.businessId, "sale", session));
    const second = await withTransaction((session) => nextCounterValue(ctx.businessId, "sale", session));
    expect([first, second]).toEqual([1, 2]);
  });

  it("numbers a document under the year of its business date", async () => {
    const ctx = context();
    const issued = await withTransaction((session) =>
      issueDocumentNumber(ctx.businessId, "sale", "2026-12-05", session),
    );
    expect(issued.number).toBe("S-2026-000001");
  });

  it("keeps the sale and purchase sequences independent", async () => {
    const ctx = context();
    const sale = await withTransaction((session) => nextCounterValue(ctx.businessId, "sale", session));
    const purchase = await withTransaction((session) => nextCounterValue(ctx.businessId, "purchase", session));
    expect([sale, purchase]).toEqual([1, 1]);
  });

  it("keeps counters separate per business", async () => {
    const a = context();
    const b = context();
    await withTransaction((session) => nextCounterValue(a.businessId, "sale", session));
    const forB = await withTransaction((session) => nextCounterValue(b.businessId, "sale", session));
    expect(forB).toBe(1);
  });
});

describe("idempotency", () => {
  it("runs the work once and replays the stored response", async () => {
    const ctx = context();
    let runs = 0;

    const run = () =>
      withTransaction((session) =>
        withIdempotency(
          {
            businessId: ctx.businessId,
            userId: ctx.userId,
            key: "key-abcdefgh",
            endpoint: "POST /sales",
            requestBody: { amount: 1000 },
            serialize: (value: string) => ({ status: 201, body: { id: value } }),
            work: async () => {
              runs += 1;
              return "sale-1";
            },
          },
          session,
        ),
      );

    const first = await run();
    const second = await run();

    expect(runs).toBe(1);
    expect(first).toMatchObject({ replayed: false, value: "sale-1" });
    expect(second).toMatchObject({ replayed: true, response: { status: 201, body: { id: "sale-1" } } });
    expect(await IdempotencyKey.countDocuments({ businessId: ctx.businessId })).toBe(1);
  });

  it("rejects a reused key that carries a different body", async () => {
    const ctx = context();
    const base = {
      businessId: ctx.businessId,
      userId: ctx.userId,
      key: "key-abcdefgh",
      endpoint: "POST /sales",
      serialize: (value: string) => ({ status: 201, body: { id: value } }),
      work: async () => "sale-1",
    };

    await withTransaction((session) =>
      withIdempotency({ ...base, requestBody: { amount: 1000 } }, session),
    );

    await expect(
      withTransaction((session) =>
        withIdempotency({ ...base, requestBody: { amount: 2000 } }, session),
      ),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("leaves no key behind when the work rolls back", async () => {
    const ctx = context();

    await expect(
      withTransaction((session) =>
        withIdempotency(
          {
            businessId: ctx.businessId,
            userId: ctx.userId,
            key: "key-abcdefgh",
            endpoint: "POST /sales",
            requestBody: { amount: 1000 },
            serialize: (value: string) => ({ status: 201, body: { id: value } }),
            work: async () => {
              throw new Error("posting failed");
            },
          },
          session,
        ),
      ),
    ).rejects.toThrow();

    // A failed attempt must not swallow the client's retry.
    expect(await IdempotencyKey.countDocuments({ businessId: ctx.businessId })).toBe(0);
  });
});

describe("hashRequest sanity for stored keys", () => {
  it("is the same digest the service would store", () => {
    expect(hashRequest({ amount: 1000 })).toBe(hashRequest({ amount: 1000 }));
  });
});

describe("reconciliation", () => {
  it("reports clean when the stock cache matches the movements", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 0, avgCostPaisa: 0 });

    await withTransaction(async (session) => {
      await applyStockChange(
        { ctx, productId: product._id, type: "opening", qtyMilli: 50_000, unitCostPaisa: 95, refType: "opening", businessDate: DATE, allowNegativeStock: false },
        session,
      );
    });

    const drift = await findStockDrift(ctx.businessId.toString());
    expect(drift).toEqual([]);
  });

  it("detects a corrupted stock cache", async () => {
    const ctx = context();
    const product = await seedProduct(ctx, { stockMilli: 0, avgCostPaisa: 0 });

    await withTransaction(async (session) => {
      await applyStockChange(
        { ctx, productId: product._id, type: "opening", qtyMilli: 50_000, unitCostPaisa: 95, refType: "opening", businessDate: DATE, allowNegativeStock: false },
        session,
      );
    });

    // Simulate drift: something moved the cache without a movement.
    await Product.updateOne({ _id: product._id }, { $set: { stockMilli: 49_000 } });

    const drift = await findStockDrift(ctx.businessId.toString());
    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({
      productId: product._id.toString(),
      cachedMilli: 49_000,
      ledgerMilli: 50_000,
    });
  });

  it("reports clean when each party's balance snapshot matches its entries", async () => {
    const ctx = context();
    const partyId = new mongoose.Types.ObjectId();

    await withTransaction(async (session) => {
      await postLedgerEntry(
        { ctx, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "opening", amountPaisa: 100_000, refType: "opening", businessDate: DATE },
        session,
      );
      await postLedgerEntry(
        { ctx, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "payment_received", amountPaisa: -40_000, refType: "payment", businessDate: DATE },
        session,
      );
    });

    expect(await findLedgerDrift(ctx.businessId.toString())).toEqual([]);
  });

  it("detects a corrupted ledger balance snapshot", async () => {
    const ctx = context();
    const partyId = new mongoose.Types.ObjectId();

    await withTransaction(async (session) => {
      await postLedgerEntry(
        { ctx, partyType: "customer", partyId, partyNameSnapshot: "রহিম", entryType: "opening", amountPaisa: 100_000, refType: "opening", businessDate: DATE },
        session,
      );
    });

    // Corrupt the snapshot only; the entry sum is unchanged.
    await LedgerEntry.updateOne(
      { businessId: ctx.businessId, sequence: 1 },
      { $set: { balanceAfterPaisa: 99_999 } },
    );

    const drift = await findLedgerDrift(ctx.businessId.toString());
    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({ cachedPaisa: 99_999, ledgerPaisa: 100_000 });
  });
});
