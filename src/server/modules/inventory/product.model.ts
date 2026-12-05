import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";
import { UNITS, type UnitOfMeasure } from "@/server/shared/quantities";

/**
 * Products.
 *
 * `stockMilli` and `avgCostPaisa` are the live balance and moving weighted
 * average cost. Both are *caches of the movement ledger*: `stockMilli` is the
 * running total of `stockMovements.qtyMilli`, and a reconciliation script
 * asserts they agree. They are stored here (rather than recomputed per request)
 * because every sale needs the current stock to run its atomic guard, and
 * aggregating the whole movement history on each sale would not scale.
 *
 * This model is defined in the stock-core phase because the atomic stock
 * guard in `stock.service` operates on this collection; the product *service*,
 * validators and UI arrive with the inventory phase.
 */

export type ProductStatus = "active" | "archived";

export interface ProductDoc {
  _id: mongoose.Types.ObjectId;
  businessId: mongoose.Types.ObjectId;
  name: string;
  nameBn?: string;
  sku: string;
  barcode?: string;
  categoryId?: mongoose.Types.ObjectId;
  unit: UnitOfMeasure;
  costPricePaisa: number;
  sellingPricePaisa: number;
  /** Current stock in milli-units. Cache of Σ stockMovements.qtyMilli. */
  stockMilli: number;
  /** Moving weighted average cost in poisa. */
  avgCostPaisa: number;
  lowStockThresholdMilli: number;
  status: ProductStatus;
  archivedAt?: Date;
  imageUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

const productSchema = new mongoose.Schema<ProductDoc>(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true },
    nameBn: { type: String, trim: true },
    sku: { type: String, required: true, trim: true },
    barcode: { type: String, trim: true },
    categoryId: { type: mongoose.Schema.Types.ObjectId },
    unit: { type: String, enum: UNITS, required: true, default: "piece" },
    costPricePaisa: { type: Number, required: true, default: 0 },
    sellingPricePaisa: { type: Number, required: true, default: 0 },
    stockMilli: { type: Number, required: true, default: 0 },
    avgCostPaisa: { type: Number, required: true, default: 0 },
    lowStockThresholdMilli: { type: Number, required: true, default: 5000 },
    status: { type: String, enum: ["active", "archived"], default: "active" },
    archivedAt: Date,
    imageUrl: String,
  },
  { timestamps: true, collection: "products" },
);

// Two products in one business cannot share an SKU.
productSchema.index({ businessId: 1, sku: 1 }, { unique: true });
// A barcode is unique when present. A *partial* index (not sparse) is used
// because Mongoose persists an absent barcode as `null`, and a sparse unique
// index still indexes `null` — which would let only one product per business
// have no barcode at all. The filter restricts the constraint to real strings.
productSchema.index(
  { businessId: 1, barcode: 1 },
  { unique: true, partialFilterExpression: { barcode: { $type: "string" } } },
);
// Product picker: active products by name.
productSchema.index({ businessId: 1, status: 1, name: 1 });
// Low-stock / stock-value scans.
productSchema.index({ businessId: 1, stockMilli: 1 });

export const Product = defineModel<ProductDoc>("Product", productSchema, "products");
