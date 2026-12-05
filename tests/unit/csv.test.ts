import { describe, expect, it } from "vitest";

import { csvCell, paisaToPlainTaka, productsToCsv } from "@/server/shared/csv";

/**
 * Unit tests for CSV serialisation.
 *
 * The risk being covered is a product name breaking the file: a comma would
 * shift columns and a leading `=` executes as a formula when the file is
 * opened in a spreadsheet.
 */

describe("csvCell", () => {
  it("quotes a plain value", () => {
    expect(csvCell("Sugar")).toBe('"Sugar"');
  });

  it("escapes an embedded quote by doubling it", () => {
    expect(csvCell('5" pipe')).toBe('"5"" pipe"');
  });

  it("keeps a comma inside one quoted cell", () => {
    expect(csvCell("Sugar, 1kg")).toBe('"Sugar, 1kg"');
  });

  it("neutralises a formula injection", () => {
    expect(csvCell("=1+1")).toBe("\"'=1+1\"");
    expect(csvCell("@SUM(A1)")).toBe("\"'@SUM(A1)\"");
  });
});

describe("paisaToPlainTaka", () => {
  it("renders poisa as a two-decimal taka string", () => {
    expect(paisaToPlainTaka(475_000)).toBe("4750.00");
    expect(paisaToPlainTaka(9500)).toBe("95.00");
    expect(paisaToPlainTaka(5)).toBe("0.05");
  });

  it("keeps the sign", () => {
    expect(paisaToPlainTaka(-1234)).toBe("-12.34");
  });
});

describe("productsToCsv", () => {
  it("emits a header and one row per product, with CRLF line endings", () => {
    const csv = productsToCsv([
      {
        name: "চিনি",
        sku: "SUGAR-1",
        unit: "kg",
        costPricePaisa: 9500,
        sellingPricePaisa: 12000,
        stockMilli: 50_000,
        stockValuePaisa: 475_000,
        lowStockThresholdMilli: 5000,
        status: "active",
      },
    ]);

    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('"Name"');
    expect(lines[1]).toContain('"চিনি"');
    expect(lines[1]).toContain('"4750.00"');
    expect(lines[1]).toContain('"50"');
  });

  it("keeps a name containing a comma in a single quoted cell", () => {
    const csv = productsToCsv([
      {
        name: "Rice, 25kg",
        sku: "R-1",
        unit: "bag",
        costPricePaisa: 100,
        sellingPricePaisa: 200,
        stockMilli: 1000,
        stockValuePaisa: 100,
        lowStockThresholdMilli: 0,
        status: "active",
      },
    ]);

    const row = csv.split("\r\n")[1]!;
    // The comma is inside quotes, so a CSV parser reads it as one cell.
    expect(row.startsWith('"Rice, 25kg",')).toBe(true);
  });
});