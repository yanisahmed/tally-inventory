import { describe, expect, it } from "vitest";

import {
  createProductSchema,
  stockAdjustmentSchema,
  updateProductSchema,
} from "@/server/modules/inventory/product.schemas";

/**
 * Unit tests for product validation.
 *
 * The schema is the trust boundary: money and quantities arrive as human
 * strings and must become exact integers here, and stock fields must never
 * pass through from a client.
 */

const valid = {
  name: "চিনি",
  sku: "SUGAR-1",
  unit: "kg",
  costPrice: "95.00",
  sellingPrice: "120",
  openingStock: "50",
  openingUnitCost: "95",
};

describe("createProductSchema", () => {
  it("converts taka to integer poisa and quantity to milli-units", () => {
    const parsed = createProductSchema.parse(valid);
    expect(parsed.costPrice).toBe(9500);
    expect(parsed.sellingPrice).toBe(12000);
    expect(parsed.openingStock).toBe(50_000);
    expect(parsed.openingUnitCost).toBe(9500);
  });

  it("accepts Bangla numerals in an amount", () => {
    const parsed = createProductSchema.parse({ ...valid, sellingPrice: "১২০" });
    expect(parsed.sellingPrice).toBe(12000);
  });

  it("rejects a fractional quantity beyond milli precision", () => {
    expect(createProductSchema.safeParse({ ...valid, openingStock: "1.2345" }).success).toBe(false);
  });

  it("rejects a zero selling price and a negative cost", () => {
    expect(createProductSchema.safeParse({ ...valid, sellingPrice: "0" }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...valid, costPrice: "-5" }).success).toBe(false);
  });

  it("rejects a zero opening stock", () => {
    expect(createProductSchema.safeParse({ ...valid, openingStock: "0" }).success).toBe(false);
  });

  it("rejects client-supplied stock or average-cost fields", () => {
    // The whole point of the whitelist: stock is not settable from a request.
    expect(createProductSchema.safeParse({ ...valid, stockMilli: 99_999 }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...valid, avgCostPaisa: 1 }).success).toBe(false);
  });

  it("allows creation with no opening stock", () => {
    const parsed = createProductSchema.parse({
      name: "লবণ",
      sku: "SALT-1",
      unit: "kg",
      costPrice: "20",
      sellingPrice: "25",
    });
    expect(parsed.openingStock).toBeUndefined();
  });

  it("accepts an optional low-stock threshold as a quantity", () => {
    const parsed = createProductSchema.parse({ ...valid, lowStockThreshold: "2.5" });
    expect(parsed.lowStockThreshold).toBe(2500);
  });
});

describe("updateProductSchema", () => {
  it("does not allow any stock field", () => {
    expect(updateProductSchema.safeParse({ stockMilli: 10 }).success).toBe(false);
  });

  it("accepts a price-only patch", () => {
    const parsed = updateProductSchema.parse({ sellingPrice: "150" });
    expect(parsed.sellingPrice).toBe(15000);
  });

  it("rejects an empty patch", () => {
    expect(updateProductSchema.safeParse({}).success).toBe(false);
  });
});

describe("stockAdjustmentSchema", () => {
  it("accepts a signed quantity with a valid reason", () => {
    const parsed = stockAdjustmentSchema.parse({
      productId: "507f1f77bcf86cd799439011",
      quantity: "-5",
      reason: "damage",
    });
    expect(parsed.quantity).toBe(-5000);
    expect(parsed.reason).toBe("damage");
  });

  it("rejects an unknown reason", () => {
    expect(
      stockAdjustmentSchema.safeParse({
        productId: "507f1f77bcf86cd799439011",
        quantity: "-5",
        reason: "because",
      }).success,
    ).toBe(false);
  });

  it("rejects a zero adjustment", () => {
    expect(
      stockAdjustmentSchema.safeParse({
        productId: "507f1f77bcf86cd799439011",
        quantity: "0",
        reason: "other",
      }).success,
    ).toBe(false);
  });
});