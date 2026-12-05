import { parseDecimal, parseDecimalStrict } from "./decimal";

/**
 * Quantities are integer milli-units. 1 piece = 1000 milli, 2.5 kg = 2500.
 *
 * Using a fixed 1/1000 unit keeps fractional units (kg, litre) exact and
 * makes stock arithmetic plain integer addition across the movement ledger.
 */

export const QTY_SCALE = 1000;

export const UNITS = [
  "piece",
  "kg",
  "gram",
  "litre",
  "ml",
  "box",
  "dozen",
  "bag",
  "bundle",
] as const;

export type UnitOfMeasure = (typeof UNITS)[number];

/** Units whose quantities are normally fractional. */
const FRACTIONAL_UNITS = new Set<UnitOfMeasure>(["kg", "gram", "litre", "ml"]);

export function isFractionalUnit(unit: UnitOfMeasure): boolean {
  return FRACTIONAL_UNITS.has(unit);
}

/** Parses a user-entered quantity into milli-units. */
export function parseQuantity(qty: string | number): number {
  if (!Number.isSafeInteger(parseDecimal(qty, QTY_SCALE).value)) {
    throw new RangeError(`Quantity out of range: ${qty}`);
  }
  return parseDecimal(qty, QTY_SCALE).value;
}

/** Strict variant: rejects e.g. 1.2345 pieces rather than silently rounding. */
export function parseQuantityStrict(qty: string | number): number {
  return parseDecimalStrict(qty, QTY_SCALE);
}

/** Renders milli-units as a decimal string without trailing zeros. */
export function formatQuantity(qtyMilli: number, locale: "bn" | "en" = "en"): string {
  if (!Number.isSafeInteger(qtyMilli)) {
    throw new TypeError(`qtyMilli must be an integer, received ${qtyMilli}`);
  }

  const whole = Math.trunc(qtyMilli / QTY_SCALE);
  const fraction = Math.abs(qtyMilli % QTY_SCALE);

  if (fraction === 0) {
    return new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US").format(whole);
  }

  const fractionText = String(fraction)
    .padStart(3, "0")
    .replace(/0+$/, "");

  const wholeText =
    locale === "bn"
      ? new Intl.NumberFormat("bn-BD").format(whole)
      : String(whole);

  return `${wholeText}.${fractionText}`;
}