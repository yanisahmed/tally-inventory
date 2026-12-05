import { z } from "zod";

/**
 * Business settings schemas.
 *
 * This is the PATCH whitelist from the plan, expressed as a schema. `.strict()`
 * means a request carrying `currency` or `ownerUserId` is rejected outright
 * rather than having those fields silently dropped.
 */

export const businessSettingsPatchSchema = z
  .strictObject({
    name: z.string().trim().min(2, "Business name must be at least 2 characters").max(80),
    ownerName: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
    address: z.string().trim().max(300),
    logoUrl: z.string().url("Logo must be a valid URL").max(500),
    localeDefault: z.enum(["bn", "en"]),
    allowNegativeStock: z.boolean(),
    defaultLowStockThresholdMilli: z
      .number()
      .int("Threshold must be a whole number")
      .min(0, "Threshold cannot be negative")
      .max(1_000_000_000, "Threshold is too large"),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "No changes supplied");

export type BusinessSettingsPatchInput = z.infer<typeof businessSettingsPatchSchema>;
