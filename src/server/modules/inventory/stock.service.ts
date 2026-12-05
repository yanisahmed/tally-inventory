import "server-only";

import { type ClientSession, type QueryFilter, type Types } from "mongoose";

import { Product, type ProductDoc } from "./product.model";
import {
  StockMovement,
  type StockAdjustmentReason,
  type StockMovementDoc,
  type StockMovementType,
  type StockRefType,
} from "./stockMovement.model";
import type { ScopeContext } from "@/server/db/scopedRepo";
import { errors } from "@/server/shared/errors";
import { divRoundHalfAwayFromZero } from "@/server/shared/money";
import { QTY_SCALE } from "@/server/shared/quantities";

/**
 * Stock service.
 *
 * The invariant: `products.stockMilli` is the running total of this product's
 * `stockMovements.qtyMilli`. Every change appends a movement and moves the
 * cache together, inside the caller's transaction.
 *
 * DecStock: an outbound change never drives stock negative (unless the
 * business opts in). The guard is an atomic conditional update — `stockMilli
 * >= qty` — so two concurrent sales of the last unit cannot both succeed; the
 * loser's update matches nothing, its transaction aborts, and it is retried or
 * fails with INSUFFICIENT_STOCK. No read-then-write window exists.
 */

export interface StockChangeInput {
  ctx: ScopeContext;
  productId: Types.ObjectId;
  type: StockMovementType;
  /** Signed: positive increases stock, negative reduces it. */
  qtyMilli: number;
  unitCostPaisa: number;
  refType: StockRefType;
  refId?: Types.ObjectId;
  refNumber?: string;
  businessDate: string;
  reason?: StockAdjustmentReason;
  note?: string;
  /** From the business settings; false makes the outbound guard strict. */
  allowNegativeStock: boolean;
}

/**
 * Moving weighted average cost.
 *
 * `newAvg = round((oldStock*oldAvg + inQty*inCost) / (oldStock + inQty))` with
 * integer rounding, so COGS derived from the average never drifts by fractions
 * of a poisa across a long history.
 */
export function weightedAverageCost(
  oldStockMilli: number,
  oldAvgCostPaisa: number,
  inQtyMilli: number,
  inUnitCostPaisa: number,
): number {
  const totalQty = oldStockMilli + inQtyMilli;
  if (totalQty <= 0) {
    return inUnitCostPaisa;
  }

  const numerator = oldStockMilli * oldAvgCostPaisa + inQtyMilli * inUnitCostPaisa;
  return divRoundHalfAwayFromZero(numerator, totalQty);
}

/** Cost of removing `qtyMilli` of stock at the current average, for COGS. */
export function costOfQuantity(qtyMilli: number, avgCostPaisa: number): number {
  return divRoundHalfAwayFromZero(qtyMilli * avgCostPaisa, QTY_SCALE);
}

/**
 * Applies one stock change, moving the product cache and appending a movement.
 * Returns the movement and the product's new stock.
 */
export async function applyStockChange(
  input: StockChangeInput,
  session: ClientSession,
): Promise<{ movement: StockMovementDoc; stockMilli: number; avgCostPaisa: number }> {
  if (input.qtyMilli === 0) {
    throw new Error("Stock movement quantity must be non-zero");
  }

  const product = await Product.findOne(
    { _id: input.productId, businessId: input.ctx.businessId },
    null,
    { session },
  ).lean<ProductDoc>();

  if (!product) {
    throw errors.notFound("Product not found");
  }

  let stockMilli: number;
  let avgCostPaisa: number;

  if (input.qtyMilli > 0) {
    // Inbound: recompute the moving average. Concurrent inbound updates to the
    // same product conflict on this document, so the transaction retries with
    // fresh values rather than double-counting a stale average.
    avgCostPaisa = weightedAverageCost(
      product.stockMilli,
      product.avgCostPaisa,
      input.qtyMilli,
      input.unitCostPaisa,
    );
    const updated = await Product.findOneAndUpdate(
      { _id: product._id, businessId: input.ctx.businessId },
      { $inc: { stockMilli: input.qtyMilli }, $set: { avgCostPaisa } },
      { returnDocument: "after", session },
    ).lean<ProductDoc>();
    stockMilli = updated!.stockMilli;
  } else {
    // Outbound: the guard lives in the filter, so it is evaluated atomically
    // alongside the decrement.
    const qty = -input.qtyMilli;
    const filter: QueryFilter<ProductDoc> = {
      _id: product._id,
      businessId: input.ctx.businessId,
    };
    if (!input.allowNegativeStock) {
      filter.stockMilli = { $gte: qty };
    }

    const updated = await Product.findOneAndUpdate(
      filter,
      { $inc: { stockMilli: -qty } },
      { returnDocument: "after", session },
    ).lean<ProductDoc>();

    if (!updated) {
      if (input.allowNegativeStock) {
        throw errors.notFound("Product not found");
      }
      throw errors.insufficientStock(product.name, product.stockMilli);
    }

    stockMilli = updated.stockMilli;
    // Sale removes at the current average; the average itself is unchanged.
    avgCostPaisa = product.avgCostPaisa;
  }

  const [movement] = await StockMovement.create(
    [
      {
        businessId: input.ctx.businessId,
        productId: product._id,
        type: input.type,
        qtyMilli: input.qtyMilli,
        unitCostPaisa: input.unitCostPaisa,
        balanceQtyMilliAfter: stockMilli,
        refType: input.refType,
        refId: input.refId,
        refNumber: input.refNumber,
        businessDate: input.businessDate,
        reason: input.reason,
        note: input.note,
        createdBy: input.ctx.userId,
      },
    ],
    { session },
  );

  return { movement: movement!.toObject() as StockMovementDoc, stockMilli, avgCostPaisa };
}

/**
 * Reverses every movement a document produced, by appending opposite
 * movements. Voiding never edits or deletes history.
 *
 * Inbound reversals (reversing a purchase) run the outbound guard, so a void
 * cannot drive stock negative when the goods were already sold on — that would
 * be a real inconsistency the caller must resolve with an adjustment.
 */
export async function reverseStockMovements(
  params: {
    ctx: ScopeContext;
    refType: StockRefType;
    refId: Types.ObjectId;
    businessDate: string;
    reason?: string;
    allowNegativeStock: boolean;
  },
  session: ClientSession,
): Promise<number> {
  const originals = await StockMovement.find(
    {
      businessId: params.ctx.businessId,
      refType: params.refType,
      refId: params.refId,
      type: { $nin: ["sale_void", "purchase_void"] },
    },
    null,
    { session },
  )
    .sort({ createdAt: 1 })
    .lean<StockMovementDoc[]>();

  for (const original of originals) {
    await applyStockChange(
      {
        ctx: params.ctx,
        productId: original.productId,
        type: params.refType === "sale" ? "sale_void" : "purchase_void",
        qtyMilli: -original.qtyMilli,
        unitCostPaisa: original.unitCostPaisa,
        refType: params.refType,
        refId: params.refId,
        businessDate: params.businessDate,
        note: params.reason ?? `Reversal of movement ${original._id.toString()}`,
        allowNegativeStock: params.allowNegativeStock,
      },
      session,
    );
  }

  return originals.length;
}

/**
 * Manual stock adjustment.
 *
 * A positive adjustment is valued at the current average cost (it was already
 * the shop's stock); a negative adjustment removes at the current average.
 * Either way the average cost is left unchanged, so a count correction has no
 * profit-and-loss effect in P0.
 */
export async function adjustStock(
  params: {
    ctx: ScopeContext;
    productId: Types.ObjectId;
    /** Signed quantity change in milli-units. */
    qtyMilli: number;
    reason: StockAdjustmentReason;
    note?: string;
    businessDate: string;
    allowNegativeStock: boolean;
  },
  session: ClientSession,
): Promise<{ movement: StockMovementDoc; stockMilli: number }> {
  const product = await Product.findOne(
    { _id: params.productId, businessId: params.ctx.businessId },
    null,
    { session },
  ).lean<ProductDoc>();

  if (!product) {
    throw errors.notFound("Product not found");
  }

  const result = await applyStockChange(
    {
      ctx: params.ctx,
      productId: params.productId,
      type: "adjustment",
      qtyMilli: params.qtyMilli,
      unitCostPaisa: product.avgCostPaisa,
      refType: "adjustment",
      businessDate: params.businessDate,
      reason: params.reason,
      note: params.note,
      allowNegativeStock: params.allowNegativeStock,
    },
    session,
  );

  return { movement: result.movement, stockMilli: result.stockMilli };
}
