import "server-only";

import mongoose, { type ClientSession, type Types } from "mongoose";

import {
  LedgerEntry,
  type LedgerEntryDoc,
  type LedgerEntryType,
  type LedgerPartyType,
  type LedgerRefType,
} from "./ledgerEntry.model";
import type { ScopeContext } from "@/server/db/scopedRepo";
import { assertPaisa } from "@/server/shared/money";

/**
 * Ledger service.
 *
 * One collection for customers and suppliers, signed so a positive amount
 * means the party owes the business. `outstanding = Σ amountPaisa` — computed,
 * never hand-maintained. Every post appends a `balanceAfterPaisa` snapshot and
 * a per-party `sequence`; the unique index on that sequence is what makes two
 * concurrent postings for the same party safe: the loser hits a duplicate key,
 * its transaction rolls back, and the retry loop recomputes the sequence and
 * balance from the now-committed state.
 */

export interface PostLedgerEntryInput {
  ctx: ScopeContext;
  partyType: LedgerPartyType;
  partyId: Types.ObjectId;
  partyNameSnapshot: string;
  entryType: LedgerEntryType;
  amountPaisa: number;
  refType: LedgerRefType;
  refId?: Types.ObjectId;
  businessDate: string;
  method?: string;
  note?: string;
  reversalOfId?: Types.ObjectId;
}

/**
 * Expected sign per entry type. `adjustment` and `reversal` may go either way
 * (a correction can increase or decrease what is owed), so they are exempt.
 */
const EXPECTED_SIGN: Partial<Record<LedgerEntryType, 1 | -1>> = {
  opening: 1,
  invoice: 1,
  purchase: 1,
  payment_received: -1,
  payment_made: -1,
  sales_return: -1,
  purchase_return: -1,
  write_off: -1,
};

const ADJUSTABLE: ReadonlySet<LedgerEntryType> = new Set(["adjustment", "reversal"]);

function assertSign(entryType: LedgerEntryType, amountPaisa: number): void {
  assertPaisa(amountPaisa, "amountPaisa");
  if (amountPaisa === 0) {
    throw new Error(`Ledger entry of type ${entryType} has a zero amount`);
  }
  if (ADJUSTABLE.has(entryType)) {
    return;
  }
  const expected = EXPECTED_SIGN[entryType];
  if (expected !== undefined && Math.sign(amountPaisa) !== expected) {
    throw new Error(
      `Ledger entry ${entryType} must be ${expected > 0 ? "positive" : "negative"}, received ${amountPaisa}`,
    );
  }
}

/**
 * Appends one entry and returns it.
 *
 * Must be called with the surrounding transaction's session so the entry, the
 * document that caused it and any cache refresh commit as one unit.
 */
export async function postLedgerEntry(
  input: PostLedgerEntryInput,
  session: ClientSession,
): Promise<LedgerEntryDoc> {
  return (await postLedgerEntries([input], session))[0]!;
}

/**
 * Appends several entries, preserving order within a party.
 *
 * A single call that posts two entries for the same party (e.g. an invoice and
 * a discount adjustment) must not give both the same sequence, so sequences
 * are computed once up front and incremented locally between writes.
 */
export async function postLedgerEntries(
  inputs: PostLedgerEntryInput[],
  session: ClientSession,
): Promise<LedgerEntryDoc[]> {
  if (inputs.length === 0) {
    return [];
  }

  // Validate before touching the database, so a bad batch writes nothing.
  for (const input of inputs) {
    assertSign(input.entryType, input.amountPaisa);
  }

  const created: LedgerEntryDoc[] = [];

  for (const input of inputs) {
    const last = await LedgerEntry.findOne(
      {
        businessId: input.ctx.businessId,
        partyType: input.partyType,
        partyId: input.partyId,
      },
      { sequence: 1, balanceAfterPaisa: 1 },
      { session },
    )
      .sort({ sequence: -1 })
      .lean();

    const sequence = (last?.sequence ?? 0) + 1;
    const balanceAfterPaisa = (last?.balanceAfterPaisa ?? 0) + input.amountPaisa;

    const [entry] = await LedgerEntry.create(
      [
        {
          businessId: input.ctx.businessId,
          partyType: input.partyType,
          partyId: input.partyId,
          partyNameSnapshot: input.partyNameSnapshot,
          entryType: input.entryType,
          amountPaisa: input.amountPaisa,
          balanceAfterPaisa,
          sequence,
          refType: input.refType,
          refId: input.refId,
          businessDate: input.businessDate,
          method: input.method,
          note: input.note,
          reversalOfId: input.reversalOfId,
          createdBy: input.ctx.userId,
        },
      ],
      { session },
    );

    created.push(entry!.toObject() as LedgerEntryDoc);
  }

  return created;
}

/**
 * Posts negated `reversal` entries for everything a document produced.
 *
 * Voiding never deletes: the original entry stays, and a matching opposite
 * entry restores the balance, keeping the audit trail readable. Returns the
 * number of entries reversed.
 */
export async function reverseLedgerEntries(
  params: {
    ctx: ScopeContext;
    refType: LedgerRefType;
    refId: Types.ObjectId;
    reason?: string;
    businessDate: string;
  },
  session: ClientSession,
): Promise<number> {
  const originals = await LedgerEntry.find(
    {
      businessId: params.ctx.businessId,
      refType: params.refType,
      refId: params.refId,
      entryType: { $ne: "reversal" },
    },
    null,
    { session },
  )
    .sort({ sequence: 1 })
    .lean();

  const reversals: PostLedgerEntryInput[] = originals.map((original) => ({
    ctx: params.ctx,
    partyType: original.partyType,
    partyId: original.partyId,
    partyNameSnapshot: original.partyNameSnapshot,
    entryType: "reversal",
    amountPaisa: -original.amountPaisa,
    refType: "reversal",
    refId: original._id,
    businessDate: params.businessDate,
    note: params.reason ?? `Reversal of entry ${original._id.toString()}`,
    reversalOfId: original._id,
  }));

  await postLedgerEntries(reversals, session);
  return reversals.length;
}

/** Current outstanding for a party: Σ signed amounts. */
export async function getPartyBalance(
  ctx: ScopeContext,
  partyType: LedgerPartyType,
  partyId: Types.ObjectId,
  session?: ClientSession | null,
): Promise<number> {
  const result = await LedgerEntry.aggregate<{ total: number }>([
    {
      $match: {
        businessId: new mongoose.Types.ObjectId(ctx.businessId),
        partyType,
        partyId: new mongoose.Types.ObjectId(partyId),
      },
    },
    { $group: { _id: null, total: { $sum: "$amountPaisa" } } },
  ]).session(session ?? null);

  return result[0]?.total ?? 0;
}

/** Total receivable (customers) or payable (suppliers) for a business. */
export async function getLedgerTotal(
  ctx: ScopeContext,
  partyType: LedgerPartyType,
): Promise<number> {
  const result = await LedgerEntry.aggregate<{ total: number }>([
    { $match: { businessId: new mongoose.Types.ObjectId(ctx.businessId), partyType } },
    { $group: { _id: null, total: { $sum: "$amountPaisa" } } },
  ]);

  return result[0]?.total ?? 0;
}

export interface StatementWindow {
  from?: string;
  to?: string;
  limit?: number;
  skip?: number;
}

/**
 * A party's statement for a business-date window, oldest first, with an
 * opening line: the balance carried in from before `from`.
 */
export async function getPartyStatement(
  ctx: ScopeContext,
  partyType: LedgerPartyType,
  partyId: Types.ObjectId,
  window: StatementWindow = {},
): Promise<{ openingPaisa: number; entries: LedgerEntryDoc[] }> {
  const dateFilter: Record<string, unknown> = {};
  if (window.from) dateFilter.$gte = window.from;
  if (window.to) dateFilter.$lte = window.to;

  const openingPaisa = window.from
    ? (
        await LedgerEntry.aggregate<{ total: number }>([
          {
            $match: {
              businessId: new mongoose.Types.ObjectId(ctx.businessId),
              partyType,
              partyId: new mongoose.Types.ObjectId(partyId),
              businessDate: { $lt: window.from },
            },
          },
          { $group: { _id: null, total: { $sum: "$amountPaisa" } } },
        ])
      )[0]?.total ?? 0
    : 0;

  const query: Record<string, unknown> = {
    businessId: ctx.businessId,
    partyType,
    partyId,
  };
  if (Object.keys(dateFilter).length > 0) {
    query.businessDate = dateFilter;
  }

  const entries = await LedgerEntry.find(query)
    .sort({ sequence: 1 })
    .skip(window.skip ?? 0)
    .limit(Math.min(window.limit ?? 500, 1000))
    .lean<LedgerEntryDoc[]>();

  return { openingPaisa, entries };
}
