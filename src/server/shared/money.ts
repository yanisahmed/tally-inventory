import { parseDecimal, parseDecimalStrict } from "./decimal";

/**
 * All money is integer poisa. 1 BDT = 100 poisa.
 *
 * Every field carrying money is suffixed `Paisa` and is an integer. This
 * module is the only place allowed to divide paisa by 100 (display only).
 */

export const PAISA_PER_TAKA = 100;

/** Largest representable amount is bounded by Number.MAX_SAFE_INTEGER poisa. */
export function assertPaisa(value: number, label = "amount"): number {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be an integer number of poisa, received ${value}`);
  }
  return value;
}

/**
 * Integer division rounding half away from zero.
 *
 * Used for unit-price x quantity and for cost of goods, where the numerator
 * is an exact integer product and the denominator is a fixed factor.
 */
export function divRoundHalfAwayFromZero(numerator: number, denominator: number): number {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator)) {
    throw new TypeError("divRoundHalfAwayFromZero requires integer arguments");
  }
  if (denominator === 0) {
    throw new RangeError("division by zero");
  }

  const negative = numerator < 0 !== denominator < 0;
  const absNumerator = Math.abs(numerator);
  const absDenominator = Math.abs(denominator);

  let quotient = Math.floor(absNumerator / absDenominator);
  const remainder = absNumerator % absDenominator;
  if (2 * remainder >= absDenominator) {
    quotient += 1;
  }

  // Negating a zero quotient would produce -0, which is not `=== 0` under
  // Object.is and serialises inconsistently. Normalise it to +0.
  if (quotient === 0) {
    return 0;
  }

  return negative ? -quotient : quotient;
}

/**
 * Parses a user-entered taka amount into poisa.
 *
 * Accepts "1,234.50", "৳ 1234.5", "১২৩৪.৫০", and numbers. Extra precision is
 * rounded half away from zero.
 */
export function parseTakaToPaisa(input: string | number): number {
  return parseDecimal(input, PAISA_PER_TAKA).value;
}

/** Strict variant: throws when the input has more than two decimals. */
export function parseTakaToPaisaStrict(input: string | number): number {
  return parseDecimalStrict(input, PAISA_PER_TAKA);
}

/** Multiplies a unit price by a quantity expressed in milli-units. */
export function multiplyUnitPriceByQuantity(unitPricePaisa: number, qtyMilli: number): number {
  assertPaisa(unitPricePaisa, "unitPricePaisa");
  if (!Number.isSafeInteger(qtyMilli)) {
    throw new TypeError(`qtyMilli must be an integer, received ${qtyMilli}`);
  }
  return divRoundHalfAwayFromZero(unitPricePaisa * qtyMilli, 1000);
}

/**
 * Splits an amount across weighted buckets so the parts sum exactly to the
 * total. Uses the largest-remainder method; ties go to the larger weight,
 * then to the earlier index.
 *
 * Used for invoice-level discounts, where the residual must land somewhere.
 */
export function allocateProportionally(totalPaisa: number, weights: number[]): number[] {
  assertPaisa(totalPaisa, "totalPaisa");

  if (weights.length === 0) {
    if (totalPaisa !== 0) {
      throw new RangeError("cannot allocate a non-zero amount across zero buckets");
    }
    return [];
  }

  if (weights.some((weight) => !Number.isSafeInteger(weight) || weight < 0)) {
    throw new TypeError("weights must be non-negative integers");
  }

  const bucketCount = weights.length;
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);

  if (weightSum === 0) {
    const allocated = new Array<number>(bucketCount).fill(0);
    allocated[bucketCount - 1] = totalPaisa;
    return allocated;
  }

  const sign = totalPaisa < 0 ? -1 : 1;
  const magnitude = Math.abs(totalPaisa);

  const floors = new Array<number>(bucketCount);
  const remainders = new Array<number>(bucketCount);
  let assigned = 0;

  for (let index = 0; index < bucketCount; index += 1) {
    const scaled = magnitude * weights[index];
    const floor = Math.floor(scaled / weightSum);
    floors[index] = floor;
    remainders[index] = scaled - floor * weightSum;
    assigned += floor;
  }

  const leftover = magnitude - assigned;
  const order = Array.from({ length: bucketCount }, (_, index) => index).sort(
    (a, b) => remainders[b] - remainders[a] || weights[b] - weights[a] || a - b,
  );

  for (let offset = 0; offset < leftover; offset += 1) {
    floors[order[offset % bucketCount]] += 1;
  }

  return floors.map((value) => (value === 0 ? 0 : value * sign));
}

/** Formats poisa for display. Bangla keeps Bangla numerals. */
export function formatTaka(
  paisa: number,
  options: { locale?: "bn" | "en"; withSymbol?: boolean; withDecimals?: boolean } = {},
): string {
  assertPaisa(paisa, "paisa");
  const { locale = "en", withSymbol = true, withDecimals = true } = options;

  const formatter = new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US", {
    minimumFractionDigits: withDecimals ? 2 : 0,
    maximumFractionDigits: withDecimals ? 2 : 0,
  });

  const body = formatter.format(paisa / PAISA_PER_TAKA);
  return withSymbol ? `৳ ${body}` : body;
}