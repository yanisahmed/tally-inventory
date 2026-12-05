import { describe, expect, it } from "vitest";

import {
  allocateProportionally,
  divRoundHalfAwayFromZero,
  formatTaka,
  multiplyUnitPriceByQuantity,
  parseTakaToPaisa,
  parseTakaToPaisaStrict,
} from "@/server/shared/money";

describe("parseTakaToPaisa", () => {
  it.each([
    ["330", 33000],
    ["330.5", 33050],
    ["330.50", 33050],
    ["0.01", 1],
    ["1234.56", 123456],
  ])("parses %s to %i poisa", (input, expected) => {
    expect(parseTakaToPaisa(input)).toBe(expected);
  });

  it("accepts a numeric input", () => {
    expect(parseTakaToPaisa(95.5)).toBe(9550);
  });

  it("strips currency symbols, spaces and thousands separators", () => {
    expect(parseTakaToPaisa("৳ 1,234.50")).toBe(123450);
    expect(parseTakaToPaisa("Tk 1,000")).toBe(100000);
  });

  it("converts Bangla numerals", () => {
    expect(parseTakaToPaisa("১,২৩৪.৫০")).toBe(123450);
  });

  it("handles negative amounts symmetrically", () => {
    expect(parseTakaToPaisa("-330.50")).toBe(-33050);
  });

  it("rounds a half away from zero", () => {
    expect(parseTakaToPaisa("0.005")).toBe(1);
    expect(parseTakaToPaisa("-0.005")).toBe(-1);
    expect(parseTakaToPaisa("0.004")).toBe(0);
  });

  it.each(["", " ", "-", "abc", "1.2.3", "৳"])("rejects invalid input %j", (input) => {
    expect(() => parseTakaToPaisa(input)).toThrow(/Invalid decimal value/);
  });

  it("rejects values beyond safe integer range", () => {
    expect(() => parseTakaToPaisa("999999999999999999")).toThrow(/safe integer range/);
  });
});

describe("parseTakaToPaisaStrict", () => {
  it("accepts exactly two decimals", () => {
    expect(parseTakaToPaisaStrict("10.99")).toBe(1099);
  });

  it("rejects a third decimal instead of rounding", () => {
    expect(() => parseTakaToPaisaStrict("10.999")).toThrow(/more precision/);
  });
});

describe("divRoundHalfAwayFromZero", () => {
  it.each([
    [10, 4, 3],
    [-10, 4, -3],
    [2, 4, 1],
    [-2, 4, -1],
    [1, 4, 0],
    [-1, 4, 0],
    [0, 7, 0],
  ])("%i / %i rounds to %i", (numerator, denominator, expected) => {
    expect(divRoundHalfAwayFromZero(numerator, denominator)).toBe(expected);
  });

  it("rejects division by zero", () => {
    expect(() => divRoundHalfAwayFromZero(1, 0)).toThrow(/division by zero/);
  });

  it("is exactly antisymmetric", () => {
    for (let numerator = -50; numerator <= 50; numerator += 1) {
      // `|| 0` normalises the -0 produced by negating a zero result.
      const negated = -divRoundHalfAwayFromZero(-numerator, 7) || 0;
      expect(divRoundHalfAwayFromZero(numerator, 7)).toBe(negated);
    }
  });
});

describe("multiplyUnitPriceByQuantity", () => {
  it("multiplies 3 kg at 110 taka", () => {
    expect(multiplyUnitPriceByQuantity(11000, 3000)).toBe(33000);
  });

  it("handles a fractional quantity exactly", () => {
    // 1.5 kg at 95.50 -> 143.25 taka
    expect(multiplyUnitPriceByQuantity(9550, 1500)).toBe(14325);
  });

  it("rounds a half-paisa away from zero", () => {
    // 0.5 kg at 0.01 -> 0.005 taka -> 1 paisa
    expect(multiplyUnitPriceByQuantity(1, 500)).toBe(1);
  });

  it("rejects non-integer quantities", () => {
    expect(() => multiplyUnitPriceByQuantity(100, 1.5)).toThrow(/must be an integer/);
  });
});

describe("allocateProportionally", () => {
  it("splits an evenly divisible total exactly", () => {
    expect(allocateProportionally(30000, [10000, 20000])).toEqual([10000, 20000]);
  });

  it("allocates the residual so parts sum to the total", () => {
    const parts = allocateProportionally(10000, [1, 1, 1]);
    expect(parts.reduce((sum, part) => sum + part, 0)).toBe(10000);
    expect(parts).toEqual([3334, 3333, 3333]);
  });

  it("always sums to the total for awkward weights", () => {
    const cases: Array<[number, number[]]> = [
      [1000, [7, 11, 13]],
      [999, [1, 2, 3, 4, 5]],
      [1, [1, 1, 1, 1]],
      [123457, [17, 29, 3, 41]],
    ];
    for (const [total, weights] of cases) {
      const parts = allocateProportionally(total, weights);
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(total);
    }
  });

  it("preserves sign for negative totals", () => {
    const parts = allocateProportionally(-10000, [1, 1, 1]);
    expect(parts.reduce((sum, part) => sum + part, 0)).toBe(-10000);
    expect(parts.every((part) => part <= 0)).toBe(true);
  });

  it("gives a zero-weight bucket nothing", () => {
    expect(allocateProportionally(500, [0, 100, 0])).toEqual([0, 500, 0]);
  });

  it("falls back to the last bucket when all weights are zero", () => {
    expect(allocateProportionally(500, [0, 0, 0])).toEqual([0, 0, 500]);
  });

  it("rejects a non-zero amount across zero buckets", () => {
    expect(() => allocateProportionally(100, [])).toThrow(/zero buckets/);
  });

  it("rejects negative weights", () => {
    expect(() => allocateProportionally(100, [5, -1])).toThrow(/non-negative/);
  });

  it("never returns fractional poisa", () => {
    for (const part of allocateProportionally(7919, [3, 5, 7, 11, 13, 17])) {
      expect(Number.isInteger(part)).toBe(true);
    }
  });
});

describe("formatTaka", () => {
  it("formats with the taka symbol and two decimals", () => {
    expect(formatTaka(123450, { locale: "en" })).toBe("৳ 1,234.50");
  });

  it("can omit decimals", () => {
    expect(formatTaka(123450, { locale: "en", withDecimals: false })).toBe("৳ 1,235");
  });

  it("uses Bangla numerals for the bn locale", () => {
    expect(formatTaka(123450, { locale: "bn" })).toContain("১");
  });

  it("rejects a non-integer amount", () => {
    expect(() => formatTaka(12.5)).toThrow(/integer number of poisa/);
  });
});