import { describe, expect, it } from "vitest";

import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/server/modules/auth/auth.schemas";

describe("registerSchema", () => {
  const valid = {
    phone: "01712345678",
    password: "S3cret-pass",
    name: "রহিম উদ্দিন",
    businessName: "রহিম স্টোর",
  };

  it("accepts a valid payload and normalises the phone", () => {
    const parsed = registerSchema.parse(valid);
    expect(parsed.phone).toBe("+8801712345678");
  });

  it("rejects an invalid phone", () => {
    const result = registerSchema.safeParse({ ...valid, phone: "01234567890" });
    expect(result.success).toBe(false);
  });

  it("rejects a short password", () => {
    const result = registerSchema.safeParse({ ...valid, password: "short" });
    expect(result.success).toBe(false);
  });

  it("rejects common passwords even when long enough", () => {
    const result = registerSchema.safeParse({ ...valid, password: "password123" });
    expect(result.success).toBe(false);
  });

  it("rejects unknown keys instead of ignoring them", () => {
    // Mass assignment guard: `status: "active"` must not slip through.
    const result = registerSchema.safeParse({ ...valid, status: "active" });
    expect(result.success).toBe(false);
  });

  it("rejects a one-character name or business name", () => {
    expect(registerSchema.safeParse({ ...valid, name: "ক" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, businessName: "ক" }).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("accepts any non-empty phone, leaving normalization to the service", () => {
    // Login must not reject a number the user typed differently from signup;
    // it should reach the credential check and fail there, uniformly.
    expect(loginSchema.safeParse({ phone: "01712345678", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ phone: "01712345678", password: "" }).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(
      loginSchema.safeParse({ phone: "01712345678", password: "x", isAdmin: true }).success,
    ).toBe(false);
  });
});

describe("forgotPasswordSchema", () => {
  it("only requires a phone", () => {
    expect(forgotPasswordSchema.safeParse({ phone: "01712345678" }).success).toBe(true);
  });

  it("rejects an empty phone", () => {
    expect(forgotPasswordSchema.safeParse({ phone: "  " }).success).toBe(false);
  });
});

describe("resetPasswordSchema", () => {
  it("requires a plausible token and a strong password", () => {
    expect(
      resetPasswordSchema.safeParse({ token: "a".repeat(43), password: "S3cret-pass" }).success,
    ).toBe(true);
    expect(
      resetPasswordSchema.safeParse({ token: "short", password: "S3cret-pass" }).success,
    ).toBe(false);
  });
});