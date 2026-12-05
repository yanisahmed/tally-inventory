import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Businesses — the tenant boundary.
 *
 * Every scoped collection is filtered by `businessId`, and that value comes
 * from the session only. Settings that change financial behaviour
 * (`allowNegativeStock`, `maxBackdateDays`) live here so a rule can differ per
 * shop without a code change.
 */

export type BusinessStatus = "active" | "archived";

export interface BusinessDoc {
  _id: mongoose.Types.ObjectId;
  ownerUserId: mongoose.Types.ObjectId;
  name: string;
  ownerName: string;
  phone: string;
  address?: string;
  logoUrl?: string;
  currency: "BDT";
  timezone: string;
  localeDefault: "bn" | "en";
  allowNegativeStock: boolean;
  defaultLowStockThresholdMilli: number;
  maxBackdateDays: number;
  status: BusinessStatus;
  createdAt: Date;
  updatedAt: Date;
}

const businessSchema = new mongoose.Schema<BusinessDoc>(
  {
    ownerUserId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    ownerName: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    address: { type: String, trim: true },
    logoUrl: String,
    currency: { type: String, enum: ["BDT"], default: "BDT" },
    timezone: { type: String, default: "Asia/Dhaka" },
    localeDefault: { type: String, enum: ["bn", "en"], default: "bn" },
    allowNegativeStock: { type: Boolean, default: false },
    defaultLowStockThresholdMilli: { type: Number, default: 5000 },
    maxBackdateDays: { type: Number, default: 90 },
    status: { type: String, enum: ["active", "archived"], default: "active" },
  },
  { timestamps: true, collection: "businesses" },
);

export const Business = defineModel<BusinessDoc>("Business", businessSchema, "businesses");
