import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Ledger entries — the append-only source of truth for what parties owe.
 *
 * Customers and suppliers share one collection discriminated by `partyType`:
 * the posting code is identical, dues and payables are one reconciliation
 * query, and half the indexes are needed. **Sign convention: positive = the
 * party owes the business.**
 *
 * `balanceAfterPaisa` is a running-balance snapshot, written at insert time so
 * a statement renders without re-summing history; `sequence` orders entries
 * per party and, via its unique index, is what serialises two concurrent
 * postings for the same party (the loser collides, the transaction retries and
 * recomputes). Immutable: corrections are `reversal` or `adjustment` entries.
 */

export type LedgerPartyType = "customer" | "supplier";

export type LedgerEntryType =
  | "opening"
  | "invoice"
  | "payment_received"
  | "payment_made"
  | "purchase"
  | "sales_return"
  | "purchase_return"
  | "adjustment"
  | "write_off"
  | "reversal";

export type LedgerRefType = "sale" | "purchase" | "payment" | "opening" | "adjustment" | "reversal";

export interface LedgerEntryDoc {
  _id: mongoose.Types.ObjectId;
  businessId: mongoose.Types.ObjectId;
  partyType: LedgerPartyType;
  partyId: mongoose.Types.ObjectId;
  partyNameSnapshot: string;
  entryType: LedgerEntryType;
  /** Signed; + = party owes the business. */
  amountPaisa: number;
  /** Running balance for this party after this entry. */
  balanceAfterPaisa: number;
  /** Monotonic per {businessId, partyType, partyId}, starting at 1. */
  sequence: number;
  refType: LedgerRefType;
  refId?: mongoose.Types.ObjectId;
  businessDate: string;
  method?: string;
  note?: string;
  reversalOfId?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
}

const ledgerEntrySchema = new mongoose.Schema<LedgerEntryDoc>(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    partyType: { type: String, enum: ["customer", "supplier"], required: true },
    partyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    partyNameSnapshot: { type: String, required: true },
    entryType: { type: String, required: true },
    amountPaisa: { type: Number, required: true },
    balanceAfterPaisa: { type: Number, required: true },
    sequence: { type: Number, required: true },
    refType: { type: String, required: true },
    refId: { type: mongoose.Schema.Types.ObjectId },
    businessDate: { type: String, required: true },
    method: String,
    note: String,
    reversalOfId: { type: mongoose.Schema.Types.ObjectId },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "ledger_entries" },
);

// Party statement / running balance, newest first.
ledgerEntrySchema.index({ businessId: 1, partyType: 1, partyId: 1, createdAt: -1 });
// Per-party ordering and the concurrency serialisation point.
ledgerEntrySchema.index(
  { businessId: 1, partyType: 1, partyId: 1, sequence: 1 },
  { unique: true },
);
// Dues-as-of-date windows.
ledgerEntrySchema.index({ businessId: 1, businessDate: 1 });
// "Reverse everything that came from document X."
ledgerEntrySchema.index({ businessId: 1, refType: 1, refId: 1 });

export const LedgerEntry = defineModel<LedgerEntryDoc>(
  "LedgerEntry",
  ledgerEntrySchema,
  "ledger_entries",
);
