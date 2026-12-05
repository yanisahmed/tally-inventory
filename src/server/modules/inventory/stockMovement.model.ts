import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Stock movements — the append-only source of truth for inventory.
 *
 * `products.stockMilli` is a cache; this ledger is the fact. Every inbound or
 * outbound event appends exactly one movement, carrying the balance *after*
 * it so a statement or reconciliation can be read without recomputing history
 * and can be checked against the running total.
 *
 * Immutable: corrections are new movements, never edits.
 */

export type StockMovementType =
  | "opening"
  | "purchase"
  | "sale"
  | "adjustment"
  | "sale_void"
  | "purchase_void"
  | "sales_return"
  | "purchase_return";

export type StockRefType = "sale" | "purchase" | "adjustment" | "opening";

export type StockAdjustmentReason =
  | "damage"
  | "theft"
  | "count_correction"
  | "expiry"
  | "other";

export interface StockMovementDoc {
  _id: mongoose.Types.ObjectId;
  businessId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  type: StockMovementType;
  /** Signed: negative reduces stock, positive increases it. */
  qtyMilli: number;
  /** Cost per unit for this movement, in poisa (used for WAC on inbound). */
  unitCostPaisa: number;
  /** product.stockMilli immediately after this movement. */
  balanceQtyMilliAfter: number;
  refType: StockRefType;
  refId?: mongoose.Types.ObjectId;
  refNumber?: string;
  businessDate: string;
  reason?: StockAdjustmentReason;
  note?: string;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
}

const stockMovementSchema = new mongoose.Schema<StockMovementDoc>(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    productId: { type: mongoose.Schema.Types.ObjectId, required: true },
    type: { type: String, required: true },
    qtyMilli: { type: Number, required: true },
    unitCostPaisa: { type: Number, required: true, default: 0 },
    balanceQtyMilliAfter: { type: Number, required: true },
    refType: { type: String, required: true },
    refId: { type: mongoose.Schema.Types.ObjectId },
    refNumber: String,
    businessDate: { type: String, required: true },
    reason: String,
    note: String,
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "stock_movements" },
);

// Movement timeline for a product; newest first.
stockMovementSchema.index({ businessId: 1, productId: 1, createdAt: -1 });
// "What moved because of sale X?" — used by void and reconciliation.
stockMovementSchema.index({ businessId: 1, refType: 1, refId: 1 });
// Daily movement scans.
stockMovementSchema.index({ businessId: 1, businessDate: 1 });

export const StockMovement = defineModel<StockMovementDoc>(
  "StockMovement",
  stockMovementSchema,
  "stock_movements",
);
