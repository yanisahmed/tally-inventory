import mongoose from "mongoose";
import { z } from "zod";

/**
 * ObjectId validation.
 *
 * Client-supplied ids reach query filters, so they are validated and coerced
 * here rather than trusted. A malformed id becomes a validation error instead
 * of a Mongoose cast exception deep inside a query.
 */

export const zObjectId = z
  .string()
  .refine((value) => mongoose.isValidObjectId(value), "Invalid identifier")
  .transform((value) => new mongoose.Types.ObjectId(value));

export function isValidObjectId(value: string): boolean {
  return mongoose.isValidObjectId(value);
}

export function toObjectId(value: string): mongoose.Types.ObjectId {
  if (!mongoose.isValidObjectId(value)) {
    throw new Error(`Invalid ObjectId: ${value}`);
  }
  return new mongoose.Types.ObjectId(value);
}
