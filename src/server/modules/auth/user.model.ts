import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Users.
 *
 * `phoneNormalized` is the identity: it is always E.164, so the unique index
 * cannot be bypassed by alternating spellings of one number. `phone` keeps the
 * same value for display, kept as a separate field so the shape survives a
 * future switch to a different display format without changing the key.
 */

export type UserStatus = "active" | "suspended";

export interface UserDoc {
  _id: mongoose.Types.ObjectId;
  phone: string;
  phoneNormalized: string;
  passwordHash: string;
  name: string;
  email?: string;
  emailVerifiedAt?: Date;
  locale: "bn" | "en";
  status: UserStatus;
  lastLoginAt?: Date;
  passwordChangedAt?: Date;
  resetTokenHash?: string;
  resetTokenExpiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new mongoose.Schema<UserDoc>(
  {
    phone: { type: String, required: true },
    phoneNormalized: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true },
    emailVerifiedAt: Date,
    locale: { type: String, enum: ["bn", "en"], default: "bn" },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    lastLoginAt: Date,
    passwordChangedAt: Date,
    resetTokenHash: { type: String, select: false },
    resetTokenExpiresAt: { type: Date, select: false },
  },
  { timestamps: true, collection: "users" },
);

// Sparse: many users may omit email, and duplicates must still be impossible.
userSchema.index({ email: 1 }, { unique: true, sparse: true });
// Password-reset lookup. Sparse keeps it small: most users have no token.
userSchema.index({ resetTokenHash: 1 }, { sparse: true });

export const User = defineModel<UserDoc>("User", userSchema, "users");
