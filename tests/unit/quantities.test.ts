import { describe, expect, it } from "vitest";

import {
  formatQuantity,
  isFractionalUnit,
  parseQuantity,
  parseQuantityStrict,
  UNITS,
} from "@/server/shared/quantities";

describe("parseQuantity", () => {
  it.each([
    ["1", 1000],
    ["2.5", 2500],
    ["0.001", 1],
    ["150", 150000],
  ])("parses %s to %i milli-units", (input, expected) => {
    expect(parseQuantity(input)).toBe(expected);
  });

  it("accepts a numeric input", () => {
    expect(parseQuantity(3)).toBe(3000);
  });

  it("converts Bangla numerals", () => {
    expect(parseQuantity("২.৫")).toBe(2500);
  });

  it("rounds beyond milli precision", () => {
    expect(parseQuantity("1.0005")).toBe(1001);
  });
});

describe("parseQuantityStrict", () => {
  it("accepts three decimals", () => {
    expect(parseQuantityStrict("1.234")).toBe(1234);
  });

  it("rejects four decimals", () => {
    expect(() => parseQuantityStrict("1.2345")).toThrow(/more precision/);
  });
});

describe("formatQuantity", () => {
  it("drops trailing zeros for whole amounts", () => {
    expect(formatQuantity(3000)).toBe("3");
  });

  it("renders a fractional amount", () => {
    expect(formatQuantity(2500)).toBe("2.5");
  });

  it("renders milli precision", () => {
    expect(formatQuantity(1234)).toBe("1.234");
  });

  it("groups thousands", () => {
    expect(formatQuantity(1500000)).toBe("1,500");
  });

  it("rejects a non-integer", () => {
    expect(() => formatQuantity(1.5)).toThrow(/must be an integer/);
  });
});

describe("units", () => {
  it("exposes the supported units", () => {
    expect(UNITS).toContain("kg");
    expect(UNITS).toContain("piece");
  });

  it("classifies fractional units", () => {
    expect(isFractionalUnit("kg")).toBe(true);
    expect(isFractionalUnit("litre")).toBe(true);
    expect(isFractionalUnit("piece")).toBe(false);
    expect(isFractionalUnit("dozen")).toBe(false);
  });
});