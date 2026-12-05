import { z } from "zod";

import { normalizeBdPhone } from "@/server/shared/phone";

/**
 * Auth input schemas.
 *
 * `.strict()` everywhere: an unexpected key is a rejected request, not a
 * silently ignored field, which closes the door on mass-assignment style
 * mistakes before they reach a model.
 */

/** A short denylist of passwords that appear at the top of every breach list. */
const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "12345678",
  "123456789",
  "1234567890",
  "qwerty123",
  "qwertyuiop",
  "iloveyou",
  "admin123",
  "letmein123",
  "welcome123",
  "bangladesh",
  "bangladesh123",
  "01712345678",
]);

export const phoneField = z
  .string()
  .trim()
  .min(1, "Mobile number is required")
  .superRefine((value, ctx) => {
    if (normalizeBdPhone(value) === null) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a valid Bangladeshi mobile number, e.g. 01712345678",
      });
    }
  })
  // Safe to assert: superRefine already rejected the null case.
  .transform((value) => normalizeBdPhone(value) as string);

export const passwordField = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(200, "Password is too long")
  .superRefine((value, ctx) => {
    if (COMMON_PASSWORDS.has(value.toLowerCase())) {
      ctx.addIssue({ code: "custom", message: "This password is too common" });
    }
  });

export const nameField = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters")
  .max(80, "Name is too long");

export const businessNameField = z
  .string()
  .trim()
  .min(2, "Business name must be at least 2 characters")
  .max(80, "Business name is too long");

export const registerSchema = z
  .strictObject({
    phone: phoneField,
    password: passwordField,
    name: nameField,
    businessName: businessNameField,
    locale: z.enum(["bn", "en"]).optional(),
  });

export const loginSchema = z
  .strictObject({
    phone: z.string().trim().min(1, "Mobile number is required"),
    password: z.string().min(1, "Password is required"),
  });

export const forgotPasswordSchema = z
  .strictObject({
    phone: z.string().trim().min(1, "Mobile number is required"),
  });

export const resetPasswordSchema = z
  .strictObject({
    token: z.string().trim().min(20, "Reset token is invalid").max(500),
    password: passwordField,
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
