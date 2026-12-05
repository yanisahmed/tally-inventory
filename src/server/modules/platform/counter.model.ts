import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Counters — human-readable document numbers.
 *
 * A sale is "S-2026-000123": the year scopes the sequence so numbering
 * restarts each year, which is what shop owners expect on a receipt. The
 * increment is atomic and lives inside the posting transaction, so two
 * concurrent sales can never receive the same number.
 */

export type CounterName = "sale" | "purchase";

export interface CounterDoc {
  _id: mongoose.Types.ObjectId;
  businessId: mongoose.Types.ObjectId;
  name: CounterName;
  value: number;
  createdAt: Date;
  updatedAt: Date;
}

const counterSchema = new mongoose.Schema<CounterDoc>(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, enum: ["sale", "purchase"], required: true },
    value: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, collection: "counters" },
);

// One sequence per business per document kind.
counterSchema.index({ businessId: 1, name: 1 }, { unique: true });

export const Counter = defineModel<CounterDoc>("Counter", counterSchema, "counters");
