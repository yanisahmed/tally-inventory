import { z } from "zod";

import { UNITS } from "@/server/shared/quantities";
import { parseQuantityStrict } from "@/server/shared/quantities";
import { parseTakaToPaisaStrict } from "@/server/shared/money";
import { zObjectId } from "@/server/shared/ids";

/**
 * Product and stock-adjustment validation.
 *
 * Money and quantity arrive from the client as strings (what a human types)
 * and are converted to integer poisa / milli-units here, at the trust
 * boundary, before anything reaches the database. Conversion is strict:
 * "1.2345" pieces is rejected rather than silently rounded, because a
 * rounded quantity is a wrong quantity on a hand-written record.
 *
 * `.strict()` makes the schemas a whitelist: `stockMilli` or `avgCostPaisa`
 * sent by a client are rejected outright, so stock can only change through
 * the stock service.
 */

const takaField = (label: string, options: { allowZero?: boolean } = {}) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .transform((value, ctx) => {
      try {
        const paisa = parseTakaToPaisaStrict(value);
        if (paisa < 0) {
          ctx.addIssue({ code: "custom", message: `${label} cannot be negative` });
          return z.NEVER;
        }
        if (!options.allowZero && paisa === 0) {
          ctx.addIssue({ code: "custom", message: `${label} must be greater than zero` });
          return z.NEVER;
        }
        return paisa;
      } catch {
        ctx.addIssue({ code: "custom", message: `${label} must be a valid amount` });
        return z.NEVER;
      }
    });

const quantityField = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .transform((value, ctx) => {
      try {
        const milli = parseQuantityStrict(value);
        if (milli <= 0) {
          ctx.addIssue({ code: "custom", message: `${label} must be greater than zero` });
          return z.NEVER;
        }
        return milli;
      } catch {
        ctx.addIssue({
          code: "custom",
          message: `${label} must be a number with at most 3 decimal places`,
        });
        return z.NEVER;
      }
    });

export const productUnitSchema = z.enum(UNITS);

/** Create a product, optionally with opening stock in the same transaction. */
export const createProductSchema = z
  .strictObject({
    name: z.string().trim().min(2, "Product name must be at least 2 characters").max(100),
    nameBn: z.string().trim().max(100),
    sku: z.string().trim().max(60),
    barcode: z.string().trim().max(60),
    categoryId: zObjectId,
    unit: productUnitSchema,
    costPrice: takaField("Cost price", { allowZero: true }),
    sellingPrice: takaField("Selling price"),
    lowStockThreshold: z
      .string()
      .trim()
      .transform((value, ctx) => {
        if (value === "") {
          return undefined;
        }
        try {
          const milli = parseQuantityStrict(value);
          if (milli < 0) {
            ctx.addIssue({ code: "custom", message: "Threshold cannot be negative" });
            return z.NEVER;
          }
          return milli;
        } catch {
          ctx.addIssue({ code: "custom", message: "Threshold must be a valid quantity" });
          return z.NEVER;
        }
      }),
    openingStock: quantityField("Opening stock"),
    openingUnitCost: takaField("Opening unit cost", { allowZero: true }),
  })
  .partial({ nameBn: true, barcode: true, categoryId: true, lowStockThreshold: true, openingStock: true, openingUnitCost: true });

export type CreateProductInput = z.infer<typeof createProductSchema>;

/** Update a product. Stock fields are intentionally absent. */
export const updateProductSchema = z
  .strictObject({
    name: z.string().trim().min(2, "Product name must be at least 2 characters").max(100),
    nameBn: z.string().trim().max(100),
    sku: z.string().trim().max(60),
    barcode: z.string().trim().max(60),
    categoryId: zObjectId,
    unit: productUnitSchema,
    costPrice: takaField("Cost price", { allowZero: true }),
    sellingPrice: takaField("Selling price"),
    lowStockThreshold: z
      .string()
      .trim()
      .transform((value, ctx) => {
        if (value === "") {
          return undefined;
        }
        try {
          return parseQuantityStrict(value);
        } catch {
          ctx.addIssue({ code: "custom", message: "Threshold must be a valid quantity" });
          return z.NEVER;
        }
      }),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "No changes supplied");

export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const STOCK_ADJUSTMENT_REASONS = [
  "damage",
  "theft",
  "count_correction",
  "expiry",
  "other",
] as const;

export const stockAdjustmentSchema = z.strictObject({
  productId: zObjectId,
  /** Positive increases stock, negative reduces it. */
  quantity: z
    .string()
    .trim()
    .min(1, "Quantity is required")
    .transform((value, ctx) => {
      try {
        const milli = parseQuantityStrict(value);
        if (milli === 0) {
          ctx.addIssue({ code: "custom", message: "Quantity cannot be zero" });
          return z.NEVER;
        }
        return milli;
      } catch {
        ctx.addIssue({ code: "custom", message: "Quantity must be a valid number" });
        return z.NEVER;
      }
    }),
  reason: z.enum(STOCK_ADJUSTMENT_REASONS),
  note: z.string().trim().max(300).optional(),
});

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;

/** List/search/filter/paginate query for the products screen. */
export const productListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  categoryId: z.string().trim().optional(),
  status: z.enum(["active", "archived", "all"]).default("active"),
  lowStock: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(["name", "stock", "value", "recent"]).default("name"),
});

export type ProductListQuery = z.infer<typeof productListQuerySchema>;