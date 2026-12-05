import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Categories — an optional grouping for products.
 *
 * Kept deliberately thin: a name, an optional Bangla name and a manual sort
 * order. Categories are archived rather than deleted so a product's history
 * keeps pointing at a real row.
 */

export interface CategoryDoc {
  _id: mongoose.Types.ObjectId;
  businessId: mongoose.Types.ObjectId;
  name: string;
  nameBn?: string;
  sortOrder: number;
  archivedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new mongoose.Schema<CategoryDoc>(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true },
    nameBn: { type: String, trim: true },
    sortOrder: { type: Number, default: 0 },
    archivedAt: Date,
  },
  { timestamps: true, collection: "categories" },
);

// Two categories in one business cannot share a name.
categorySchema.index({ businessId: 1, name: 1 }, { unique: true });
// Category picker / list ordering.
categorySchema.index({ businessId: 1, sortOrder: 1, name: 1 });

export const Category = defineModel<CategoryDoc>("Category", categorySchema, "categories");