import { describe, expect, it } from "vitest";

import { formatBdPhoneDisplay, isValidBdPhone, normalizeBdPhone } from "@/server/shared/phone";

describe("normalizeBdPhone", () => {
  it("accepts the local trunk-zero form", () => {
    expect(normalizeBdPhone("01712345678")).toBe("+8801712345678");
  });

  it("accepts a country-code number with or without plus", () => {
    expect(normalizeBdPhone("+8801712345678")).toBe("+8801712345678");
    expect(normalizeBdPhone("8801712345678")).toBe("+8801712345678");
  });

  it("accepts a number typed without the trunk zero", () => {
    expect(normalizeBdPhone("1712345678")).toBe("+8801712345678");
  });

  it("normalises Bangla numerals", () => {
    expect(normalizeBdPhone("০১৭১২৩৪৫৬৭৮")).toBe("+8801712345678");
  });

  it("ignores spaces, dashes and brackets", () => {
    expect(normalizeBdPhone("017-1234 5678")).toBe("+8801712345678");
    expect(normalizeBdPhone("(017) 12345678")).toBe("+8801712345678");
  });

  it("rejects operator prefixes Bangladesh does not issue", () => {
    // Second digit after the 1 must be 3-9.
    expect(normalizeBdPhone("01212345678")).toBeNull();
    expect(normalizeBdPhone("01012345678")).toBeNull();
  });

  it("rejects wrong lengths and junk", () => {
    expect(normalizeBdPhone("0171234567")).toBeNull();
    expect(normalizeBdPhone("017123456789")).toBeNull();
    expect(normalizeBdPhone("not a phone")).toBeNull();
    expect(normalizeBdPhone("")).toBeNull();
  });
});

describe("isValidBdPhone", () => {
  it("mirrors normalization", () => {
    expect(isValidBdPhone("01712345678")).toBe(true);
    expect(isValidBdPhone("01234567890")).toBe(false);
  });
});

describe("formatBdPhoneDisplay", () => {
  it("renders the local form merchants read aloud", () => {
    expect(formatBdPhoneDisplay("+8801712345678")).toBe("01712345678");
  });

  it("passes through anything unrecognised rather than corrupting it", () => {
    expect(formatBdPhoneDisplay("+15551234567")).toBe("+15551234567");
  });
});