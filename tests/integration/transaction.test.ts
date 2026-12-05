import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbConnect, dbDisconnect } from "@/server/db/mongoose";
import { withTransaction } from "@/server/db/transaction";

/**
 * Proves the transaction plumbing works against the configured database.
 *
 * If this suite fails at connect, the database is standalone and financial
 * postings cannot be atomic — fix the URI before building anything else.
 *
 * Models here are written with explicit document interfaces. Letting
 * TypeScript infer them from schemas causes pathological generic expansion
 * in Mongoose 9 and exhausts the compiler heap.
 */

interface LedgerEntryDoc {
  businessId: mongoose.Types.ObjectId;
  amountPaisa: number;
  note?: string;
}

interface UniqueKeyDoc {
  businessId: mongoose.Types.ObjectId;
  key: string;
}

interface CounterDoc {
  businessId: mongoose.Types.ObjectId;
  value: number;
}

/** Reuses an existing registration so module re-evaluation cannot clash. */
function defineModel<T>(
  name: string,
  schema: mongoose.Schema<T>,
  collection: string,
): mongoose.Model<T> {
  const existing = mongoose.models[name] as mongoose.Model<T> | undefined;
  if (existing) {
    return existing;
  }
  return mongoose.model<T>(name, schema, collection);
}

const Ledger = defineModel<LedgerEntryDoc>(
  "TestLedgerEntry",
  new mongoose.Schema<LedgerEntryDoc>(
    {
      businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
      amountPaisa: { type: Number, required: true },
      note: String,
    },
    { collection: "test_ledger_entries" },
  ),
  "test_ledger_entries",
);

beforeAll(async () => {
  await dbConnect();
  await Ledger.deleteMany({});
});

afterAll(async () => {
  await Ledger.deleteMany({});
  await dbDisconnect();
});

describe("database connectivity", () => {
  it("reports a replica set (transactions available)", async () => {
    const admin = mongoose.connection.db!.admin();
    const hello = (await admin.command({ hello: 1 })) as { setName?: string };
    expect(hello.setName).toBeDefined();
  });
});

describe("withTransaction", () => {
  it("commits all writes together", async () => {
    const businessId = new mongoose.Types.ObjectId();

    const committed = await withTransaction(async (session) => {
      await Ledger.create([{ businessId, amountPaisa: 1000, note: "invoice" }], { session });
      await Ledger.create([{ businessId, amountPaisa: -400, note: "payment" }], { session });
      return "done";
    });

    expect(committed).toBe("done");

    const entries = await Ledger.find({ businessId }).lean();
    expect(entries).toHaveLength(2);
    expect(entries.reduce((sum, entry) => sum + entry.amountPaisa, 0)).toBe(600);
  });

  it("rolls back every write when the work throws", async () => {
    const businessId = new mongoose.Types.ObjectId();

    await expect(
      withTransaction(async (session) => {
        await Ledger.create([{ businessId, amountPaisa: 5000, note: "sale" }], { session });
        throw new Error("simulated failure mid-posting");
      }),
    ).rejects.toThrow();

    // The critical guarantee: no half-applied financial record survives.
    expect(await Ledger.countDocuments({ businessId })).toBe(0);
  });

  it("rolls back on a duplicate key violation", async () => {
    const businessId = new mongoose.Types.ObjectId();
    const Unique = defineModel<UniqueKeyDoc>(
      "TestUniqueKey",
      new mongoose.Schema<UniqueKeyDoc>(
        { businessId: mongoose.Schema.Types.ObjectId, key: { type: String, unique: true } },
        { collection: "test_unique_keys" },
      ),
      "test_unique_keys",
    );

    // autoIndex is off (correct for production), so the unique constraint
    // must be created explicitly — the discipline create-indexes.ts enforces.
    // Drop first so a previous failed run cannot block the index build.
    await Unique.collection.drop().catch(() => undefined);
    await Unique.createIndexes();

    await expect(
      withTransaction(async (session) => {
        await Unique.create([{ businessId, key: "abc" }], { session });
        await Unique.create([{ businessId, key: "abc" }], { session });
      }),
    ).rejects.toThrow();

    expect(await Unique.countDocuments({ businessId })).toBe(0);
  });

  it("serialises conflicting concurrent postings", async () => {
    const businessId = new mongoose.Types.ObjectId();
    const Counter = defineModel<CounterDoc>(
      "TestCounter",
      new mongoose.Schema<CounterDoc>(
        { businessId: mongoose.Schema.Types.ObjectId, value: Number },
        { collection: "test_counters" },
      ),
      "test_counters",
    );

    await Counter.deleteMany({ businessId });
    await Counter.create({ businessId, value: 0 });

    const increment = () =>
      withTransaction(async (session) => {
        const doc = await Counter.findOne({ businessId }).session(session);
        if (!doc) {
          throw new Error("missing counter");
        }
        doc.value += 1;
        await doc.save({ session });
      });

    await Promise.all([increment(), increment(), increment()]);

    const final = await Counter.findOne({ businessId }).lean();
    expect(final?.value).toBe(3);
  });
});