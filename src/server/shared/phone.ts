import { normalizeDigits } from "./decimal";

/**
 * Bangladeshi mobile numbers.
 *
 * Stored normalized as E.164 (`+8801XXXXXXXXX`) so two spellings of the same
 * number can never create two accounts. Display helpers render the local
 * `01XXXXXXXXX` form shop owners read aloud.
 */

const BD_MOBILE_PATTERN = /^\+8801[3-9]\d{8}$/;

/** Returns the E.164 form, or null when the input is not a valid BD mobile. */
export function normalizeBdPhone(input: string): string | null {
  const digits = normalizeDigits(input).replace(/\D/g, "");

  let candidate: string | null = null;

  if (digits.length === 11 && digits.startsWith("0")) {
    // Local: 01712345678
    candidate = `+880${digits.slice(1)}`;
  } else if (digits.length === 13 && digits.startsWith("880")) {
    // Already-country-code, missing plus: 8801712345678
    candidate = `+${digits}`;
  } else if (digits.length === 10 && digits.startsWith("1")) {
    // Missing trunk zero: 1712345678
    candidate = `+880${digits}`;
  }

  return candidate !== null && BD_MOBILE_PATTERN.test(candidate) ? candidate : null;
}

export function isValidBdPhone(input: string): boolean {
  return normalizeBdPhone(input) !== null;
}

/** E.164 back to the local `01XXXXXXXXX` form merchants recognise. */
export function formatBdPhoneDisplay(normalized: string): string {
  return BD_MOBILE_PATTERN.test(normalized) ? `0${normalized.slice(4)}` : normalized;
}
