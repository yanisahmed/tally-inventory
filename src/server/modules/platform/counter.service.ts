import "server-only";

import type { ClientSession, Types } from "mongoose";

import { Counter, type CounterName } from "./counter.model";

/**
 * Document numbering.
 *
 * `S-2026-000123` is what a shop owner expects to see on a receipt: a year
 * scope so the sequence restarts each January, and a zero-padded counter that
 * stays readable. The increment is a single atomic `$inc`, and callers run it
 * inside the same transaction as the document it numbers, so two concurrent
 * sales can never be handed the same number.
 */

const PREFIX: Record<CounterName, string> = { sale: "S", purchase: "P" };

/**
 * Reserves the next value in a business's sequence.
 *
 * `upsert: true` means the first call for a business creates the counter at 1.
 * The unique `{businessId, name}` index makes two concurrent first-calls
 * collide with a duplicate-key error; the transaction layer retries the loser,
 * which then reads the committed row and increments to 2.
 */
export async function nextCounterValue(
  businessId: Types.ObjectId,
  name: CounterName,
  session?: ClientSession | null,
): Promise<number> {
  const counter = await Counter.findOneAndUpdate(
    { businessId, name },
    { $inc: { value: 1 } },
    { returnDocument: "after", upsert: true, session: session ?? null },
  ).lean();

  return counter!.value;
}

/** `S-2026-000123` — the display form of a numbered document. */
export function formatDocumentNumber(
  kind: CounterName,
  year: number,
  sequence: number,
): string {
  return `${PREFIX[kind]}-${year}-${String(sequence).padStart(6, "0")}`;
}

/**
 * Reserves a value and returns both the raw sequence and the formatted number.
 * The year is taken from the document's business date, so a sale backdated
 * into last December still numbers under that year.
 */
export async function issueDocumentNumber(
  businessId: Types.ObjectId,
  kind: CounterName,
  businessDate: string,
  session?: ClientSession | null,
): Promise<{ number: string; sequence: number }> {
  const year = Number(businessDate.slice(0, 4));
  const sequence = await nextCounterValue(businessId, kind, session);
  return { number: formatDocumentNumber(kind, year, sequence), sequence };
}
