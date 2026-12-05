import { describe, expect, it } from "vitest";

import {
  addBusinessDays,
  assertBusinessDate,
  assertBusinessDateWithinWindow,
  businessDateRange,
  businessDayDifference,
  businessToday,
  BusinessDateError,
  toBusinessDate,
} from "@/server/shared/businessDate";

describe("toBusinessDate", () => {
  it("groups a late-night Dhaka sale into the Dhaka calendar day", () => {
    // 2026-12-05T00:30 in Dhaka is 2026-12-04T18:30 UTC.
    const instant = new Date("2026-12-04T18:30:00.000Z");
    expect(toBusinessDate(instant, "Asia/Dhaka")).toBe("2026-12-05");
  });

  it("keeps the previous UTC day distinct for a UTC business", () => {
    const instant = new Date("2026-12-04T18:30:00.000Z");
    expect(toBusinessDate(instant, "UTC")).toBe("2026-12-04");
  });

  it("handles the Dhaka midnight boundary exactly", () => {
    expect(toBusinessDate(new Date("2026-12-04T17:59:59.999Z"))).toBe("2026-12-04");
    expect(toBusinessDate(new Date("2026-12-04T18:00:00.000Z"))).toBe("2026-12-05");
  });

  it("respects a timezone with daylight saving instead of a fixed offset", () => {
    // London is UTC+1 in July, UTC+0 in January.
    expect(toBusinessDate(new Date("2026-07-01T23:30:00.000Z"), "Europe/London")).toBe("2026-07-02");
    expect(toBusinessDate(new Date("2026-01-01T23:30:00.000Z"), "Europe/London")).toBe("2026-01-01");
  });

  it("rejects an invalid Date", () => {
    expect(() => toBusinessDate(new Date("nope"))).toThrow(BusinessDateError);
  });
});

describe("assertBusinessDate", () => {
  it("accepts a real date", () => {
    expect(assertBusinessDate("2026-02-28")).toBe("2026-02-28");
  });

  it("rejects a leap day in a non-leap year", () => {
    expect(() => assertBusinessDate("2026-02-29")).toThrow(/Not a real calendar date/);
  });

  it("accepts a leap day in a leap year", () => {
    expect(assertBusinessDate("2028-02-29")).toBe("2028-02-29");
  });

  it.each(["2026-13-01", "2026-00-10", "2026-1-1", "05-12-2026", "", "ab-cd-ef"])(
    "rejects malformed date %s",
    (value) => {
      expect(() => assertBusinessDate(value)).toThrow(BusinessDateError);
    },
  );
});

describe("addBusinessDays", () => {
  it("crosses a month boundary", () => {
    expect(addBusinessDays("2026-01-31", 1)).toBe("2026-02-01");
  });

  it("crosses a year boundary backwards", () => {
    expect(addBusinessDays("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("handles a leap year", () => {
    expect(addBusinessDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("is reversible", () => {
    expect(addBusinessDays(addBusinessDays("2026-12-05", 30), -30)).toBe("2026-12-05");
  });
});

describe("businessDayDifference", () => {
  it("counts inclusive span as a difference of zero for the same day", () => {
    expect(businessDayDifference("2026-12-05", "2026-12-05")).toBe(0);
  });

  it("counts forward and backward symmetrically", () => {
    expect(businessDayDifference("2026-12-01", "2026-12-05")).toBe(4);
    expect(businessDayDifference("2026-12-05", "2026-12-01")).toBe(-4);
  });

  it("is unaffected by month lengths", () => {
    expect(businessDayDifference("2026-02-27", "2026-03-01")).toBe(2);
  });
});

describe("assertBusinessDateWithinWindow", () => {
  const today = "2026-12-05";

  it("accepts today", () => {
    expect(() =>
      assertBusinessDateWithinWindow(today, { today, maxBackdateDays: 90 }),
    ).not.toThrow();
  });

  it("accepts exactly the backdate limit", () => {
    expect(() =>
      assertBusinessDateWithinWindow("2026-09-06", { today, maxBackdateDays: 90 }),
    ).not.toThrow();
  });

  it("rejects one day beyond the limit", () => {
    expect(() =>
      assertBusinessDateWithinWindow("2026-09-05", { today, maxBackdateDays: 90 }),
    ).toThrow(/limit is 90/);
  });

  it("rejects a future date by default", () => {
    expect(() =>
      assertBusinessDateWithinWindow("2026-12-06", { today, maxBackdateDays: 90 }),
    ).toThrow(/in the future/);
  });

  it("allows a future date when explicitly permitted", () => {
    expect(() =>
      assertBusinessDateWithinWindow("2026-12-06", {
        today,
        maxBackdateDays: 90,
        allowFuture: true,
      }),
    ).not.toThrow();
  });
});

describe("businessDateRange", () => {
  it("returns inclusive endpoints", () => {
    expect(businessDateRange("2026-12-01", "2026-12-05")).toEqual({
      start: "2026-12-01",
      end: "2026-12-05",
    });
  });

  it("rejects a reversed range", () => {
    expect(() => businessDateRange("2026-12-05", "2026-12-01")).toThrow(/is after end/);
  });
});

describe("businessToday", () => {
  it("derives today from the supplied clock", () => {
    expect(businessToday("Asia/Dhaka", new Date("2026-12-04T20:00:00.000Z"))).toBe("2026-12-05");
  });
});