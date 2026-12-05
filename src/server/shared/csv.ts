import { PAISA_PER_TAKA } from "./money";
import { formatQuantity } from "./quantities";

/**
 * CSV export serialisation (T-024).
 *
 * Kept as a pure module rather than inline in the route so the escaping rules
 * are testable: a shop's product names are free text and may contain commas,
 * quotes, newlines, or a leading `=` that a spreadsheet would execute.
 */

/** Wraps a value as a quoted CSV cell, neutralising formula injection. */
export function csvCell(value: string | number): string {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Renders integer poisa as a plain decimal taka string, e.g. 475000 -> "4750.00". */
export function paisaToPlainTaka(paisa: number): string {
  const sign = paisa < 0 ? "-" : "";
  const abs = Math.abs(paisa);
  const whole = Math.floor(abs / PAISA_PER_TAKA);
  const fraction = abs % PAISA_PER_TAKA;
  return `${sign}${whole}.${String(fraction).padStart(2, "0")}`;
}

export interface ProductCsvRow {
  name: string;
  nameBn?: string;
  sku: string;
  barcode?: string;
  unit: string;
  costPricePaisa: number;
  sellingPricePaisa: number;
  stockMilli: number;
  stockValuePaisa: number;
  lowStockThresholdMilli: number;
  status: string;
}

const HEADER = [
  "Name",
  "Name (Bangla)",
  "SKU",
  "Barcode",
  "Unit",
  "Cost price",
  "Selling price",
  "Stock",
  "Stock value",
  "Low-stock threshold",
  "Status",
];

/** Serialises products to CSV text with a CRLF line ending (Excel-friendly). */
export function productsToCsv(products: ProductCsvRow[]): string {
  const rows = products.map((product) =>
    [
      csvCell(product.name),
      csvCell(product.nameBn ?? ""),
      csvCell(product.sku),
      csvCell(product.barcode ?? ""),
      csvCell(product.unit),
      csvCell(paisaToPlainTaka(product.costPricePaisa)),
      csvCell(paisaToPlainTaka(product.sellingPricePaisa)),
      csvCell(formatQuantity(product.stockMilli, "en")),
      csvCell(paisaToPlainTaka(product.stockValuePaisa)),
      csvCell(formatQuantity(product.lowStockThresholdMilli, "en")),
      csvCell(product.status),
    ].join(","),
  );

  return [HEADER.map(csvCell).join(","), ...rows].join("\r\n");
}