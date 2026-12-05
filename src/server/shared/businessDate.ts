/**
 * Business dates.
 *
 * A transaction is stamped with the calendar date of the *business*
 * timezone, not the UTC date. A sale made at 00:30 in Dhaka belongs to that
 * Dhaka day even though UTC still shows the previous day. All daily reports
 * group by this string, never by the raw timestamp.
 */

export const DEFAULT_TIMEZONE = "Asia/Dhaka";

/** YYYY-MM-DD, validated as a real calendar date. */
export type BusinessDate = string;

const BUSINESS_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export class BusinessDateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BusinessDateError";
  }
}

/**
 * Extracts the calendar date for a timezone using Intl, which handles DST
 * and offset changes correctly instead of assuming a fixed UTC+6.
 */
export function toBusinessDate(instant: Date, timeZone: string = DEFAULT_TIMEZONE): BusinessDate {
  if (Number.isNaN(instant.getTime())) {
    throw new BusinessDateError("Invalid Date supplied to toBusinessDate");
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);

  const read = (type: Intl.DateTimeFormatPartTypes): string => {
    const part = parts.find((candidate) => candidate.type === type);
    if (!part) {
      throw new BusinessDateError(`Unable to read "${type}" for timezone ${timeZone}`);
    }
    return part.value;
  };

  return `${read("year")}-${read("month")}-${read("day")}`;
}

/** Validates shape and real-calendar existence (rejects 2026-02-30). */
export function assertBusinessDate(value: string): BusinessDate {
  if (!BUSINESS_DATE_PATTERN.test(value)) {
    throw new BusinessDateError(`Business date must be YYYY-MM-DD, received "${value}"`);
  }

  const [year, month, day] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));

  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new BusinessDateError(`Not a real calendar date: "${value}"`);
  }

  return value;
}

/** Today's business date in the given timezone. */
export function businessToday(
  timeZone: string = DEFAULT_TIMEZONE,
  now: Date = new Date(),
): BusinessDate {
  return toBusinessDate(now, timeZone);
}

/** Adds whole days to a business date, staying in date-space (no DST risk). */
export function addBusinessDays(date: BusinessDate, days: number): BusinessDate {
  assertBusinessDate(date);
  if (!Number.isInteger(days)) {
    throw new TypeError(`days must be an integer, received ${days}`);
  }

  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));

  return shifted.toISOString().slice(0, 10);
}

/** Inclusive count of days from `start` to `end`. */
export function businessDayDifference(start: BusinessDate, end: BusinessDate): number {
  assertBusinessDate(start);
  assertBusinessDate(end);

  const toUtc = (value: BusinessDate): number => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };

  return Math.round((toUtc(end) - toUtc(start)) / 86_400_000);
}

/**
 * Backdating guard: the business date must not be in the future and must not
 * be older than `maxBackdateDays`.
 */
export function assertBusinessDateWithinWindow(
  date: BusinessDate,
  options: {
    today: BusinessDate;
    maxBackdateDays: number;
    allowFuture?: boolean;
  },
): void {
  assertBusinessDate(date);

  const { today, maxBackdateDays, allowFuture = false } = options;
  const age = businessDayDifference(date, today);

  if (age < 0 && !allowFuture) {
    throw new BusinessDateError(`Business date ${date} is in the future (today is ${today})`);
  }

  if (age > maxBackdateDays) {
    throw new BusinessDateError(
      `Business date ${date} is ${age} days old; limit is ${maxBackdateDays}`,
    );
  }
}

/** Inclusive [start, end] range for a report window. */
export function businessDateRange(from: BusinessDate, to: BusinessDate): {
  start: BusinessDate;
  end: BusinessDate;
} {
  assertBusinessDate(from);
  assertBusinessDate(to);
  if (businessDayDifference(from, to) < 0) {
    throw new BusinessDateError(`Range start ${from} is after end ${to}`);
  }
  return { start: from, end: to };
}