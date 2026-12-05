import { describe, expect, it } from "vitest";

import { canonicalJson, hashRequest } from "@/server/shared/hash";
import { formatDocumentNumber } from "@/server/modules/platform/counter.service";
import { costOfQuantity, weightedAverageCost } from "@/server/modules/inventory/stock.service";

describe("weightedAverageCost", () => {
  it("blends incoming stock with existing stock by quantity", () => {
    // 10 @ 100 + 10 @ 200 → 20 units at 150.
    expect(weightedAverageCost(10_000, 100, 10_000, 200)).toBe(150);
  });

  it("weights proportionally when quantities differ", () => {
    // 90 @ 400 + 10 @ 900 → (36000 + 9000) / 100 = 450.
    expect(weightedAverageCost(90_000, 400, 10_000, 900)).toBe(450);
  });

  it("takes the incoming cost when there is no existing stock", () => {
    expect(weightedAverageCost(0, 0, 5_000, 777)).toBe(777);
  });

  it("rounds half away from zero, keeping integer poisa", () => {
    // (3 @ 100 + 1 @ 101) / 4 = 100.25 → 100
    expect(weightedAverageCost(3_000, 100, 1_000, 101)).toBe(100);
    // (1 @ 100 + 1 @ 101) / 2 = 100.5 → 101
    expect(weightedAverageCost(1_000, 100, 1_000, 101)).toBe(101);
  });

  it("handles a negative-balance product without dividing into a hole", () => {
    // Net quantity zero: fall back to the incoming cost rather than divide by 0.
    expect(weightedAverageCost(-1_000, 100, 1_000, 250)).toBe(250);
  });
});

describe("costOfQuantity", () => {
  it("values a whole-unit removal", () => {
    expect(costOfQuantity(3_000, 4_500)).toBe(13_500);
  });

  it("values a fractional removal to the nearest poisa", () => {
    // 0.5 kg at 33 poisa/unit → 16.5 → 17 (half away from zero).
    expect(costOfQuantity(500, 33)).toBe(17);
  });
});

describe("formatDocumentNumber", () => {
  it("zero-pads the sequence to six digits", () => {
    expect(formatDocumentNumber("sale", 2026, 123)).toBe("S-2026-000123");
  });

  it("uses P for purchases", () => {
    expect(formatDocumentNumber("purchase", 2026, 45)).toBe("P-2026-000045");
  });

  it("does not truncate a sequence past six digits", () => {
    expect(formatDocumentNumber("sale", 2026, 1_234_567)).toBe("S-2026-1234567");
  });
});

describe("hashRequest", () => {
  it("is stable across key order", () => {
    expect(hashRequest({ a: 1, b: 2 })).toBe(hashRequest({ b: 2, a: 1 }));
  });

  it("ignores undefined keys but not null", () => {
    expect(hashRequest({ a: 1, b: undefined })).toBe(hashRequest({ a: 1 }));
    expect(hashRequest({ a: 1, b: null })).not.toBe(hashRequest({ a: 1 }));
  });

  it("distinguishes genuinely different bodies", () => {
    expect(hashRequest({ amount: 100 })).not.toBe(hashRequest({ amount: 200 }));
  });

  it("treats a Date and its ISO string as equivalent", () => {
    const when = new Date("2026-12-05T00:00:00.000Z");
    expect(hashRequest({ when })).toBe(hashRequest({ when: when.toISOString() }));
  });

  it("produces canonical JSON with sorted keys", () => {
    expect(canonicalJson({ z: 1, a: 2 })).toBe('{"a":2,"z":1}');
  });
});
