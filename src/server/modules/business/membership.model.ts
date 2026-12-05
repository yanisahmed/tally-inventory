import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Business memberships — who may act on a business and in what role.
 *
 * P0 has a single owner per business, but authorization already reads the
 * membership rather than the business's owner field, so adding staff in P1 is
 * a data change instead of an authorization rewrite.
 */

export type MembershipRole = "owner" | "manager" | "cashier";
export type MembershipStatus = "active" | "invited" | "revoked";

export interface BusinessMembershipDoc {
  _id: mongoose.Types.ObjectId;
  businessId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  role: MembershipRole;
  status: MembershipStatus;
  permissions: string[];
  invitedAt?: Date;
  acceptedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const membershipSchema = new mongoose.Schema<BusinessMembershipDoc>(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    role: {
      type: String,
      enum: ["owner", "manager", "cashier"],
      default: "owner",
    },
    status: {
      type: String,
      enum: ["active", "invited", "revoked"],
      default: "active",
    },
    permissions: { type: [String], default: [] },
    invitedAt: Date,
    acceptedAt: Date,
  },
  { timestamps: true, collection: "business_memberships" },
);

// One membership per user per business; a duplicate is a bug, not a state.
membershipSchema.index({ businessId: 1, userId: 1 }, { unique: true });
// "Which businesses can this user act on?" — the per-request authz lookup.
membershipSchema.index({ userId: 1, status: 1 });

export const BusinessMembership = defineModel<BusinessMembershipDoc>(
  "BusinessMembership",
  membershipSchema,
  "business_memberships",
);
