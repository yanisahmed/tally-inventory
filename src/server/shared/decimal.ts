/**
 * Exact decimal parsing into scaled integers (paisa, milli-units).
 *
 * Money and quantities are never stored as floats. This module owns the
 * string -> scaled-integer conversion so that a single implementation is
 * tested instead of scattered `* 100` calls.
 */

const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";

/** Converts Bangla numerals to ASCII so shop owners can type ১,২৩৪. */
export function normalizeDigits(input: string): string {
  return input.replace(/[০-৯]/g, (char) => String(BANGLA_DIGITS.indexOf(char)));
}

export type ParsedDecimal = {
  /** Signed scaled integer, e.g. 1234.565 at scale 100 -> 123457. */
  value: number;
  /** True when the input carried more precision than the scale allows. */
  rounded: boolean;
};

/**
 * Parses a decimal string or number into a scaled integer.
 *
 * Rounding is half-away-from-zero and sign-symmetric, so negating an amount
 * yields exactly the negated scaled value. That symmetry is what lets a
 * reversal ledger entry cancel its original with no rounding residue.
 */
export function parseDecimal(input: string | number, scale: number): ParsedDecimal {
  if (!Number.isInteger(scale) || scale < 1) {
    throw new RangeError(`scale must be a positive integer, received ${scale}`);
  }

  const raw = normalizeDigits(String(input))
    .trim()
    .replace(/[\s,_]/g, "")
    .replace(/৳|Tk|tk|TK/g, "");

  if (raw === "" || raw === "-" || raw === "+" || raw === ".") {
    throw new Error(`Invalid decimal value: "${String(input)}"`);
  }

  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(raw);
  if (!match) {
    throw new Error(`Invalid decimal value: "${String(input)}"`);
  }

  const [, signToken, integerToken, fractionToken = ""] = match;
  if (integerToken === "" && fractionToken === "") {
    throw new Error(`Invalid decimal value: "${String(input)}"`);
  }

  const digits = String(scale).length - 1;
  const paddedFraction = fractionToken.padEnd(digits, "0");
  const keptFraction = paddedFraction.slice(0, digits);
  const discarded = paddedFraction.slice(digits);

  let magnitude = Number(integerToken || "0") * scale + Number(keptFraction || "0");
  const rounded = /[1-9]/.test(discarded);

  if (rounded && Number(discarded[0]) >= 5) {
    magnitude += 1;
  }

  const value = signToken === "-" ? -magnitude : magnitude;

  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Value out of safe integer range: "${String(input)}"`);
  }

  // Avoid -0: it serialises inconsistently and is not `=== 0` under Object.is.
  return { value: value === 0 ? 0 : value, rounded };
}

/** Parses into a scaled integer, rejecting inputs that lose precision. */
export function parseDecimalStrict(input: string | number, scale: number): number {
  const { value, rounded } = parseDecimal(input, scale);
  if (rounded) {
    throw new Error(
      `Value "${String(input)}" has more precision than ${Math.log10(scale)} decimal place(s)`,
    );
  }
  return value;
}