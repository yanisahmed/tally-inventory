import "server-only";

import type mongoose from "mongoose";

import { Business, type BusinessDoc } from "./business.model";
import { BusinessMembership } from "./membership.model";
import { errors } from "@/server/shared/errors";

/**
 * Business access.
 *
 * Authorization always goes through a membership lookup rather than trusting
 * the business's `ownerUserId`. That keeps the door open for staff roles
 * without changing how every route answers "may this user act here?".
 */

export interface BusinessContext {
  businessId: mongoose.Types.ObjectId;
  role: "owner" | "manager" | "cashier";
  business: BusinessDoc;
}

/** Resolves the user's active business, or null when they have none yet. */
export async function loadPrimaryBusiness(
  userId: mongoose.Types.ObjectId,
): Promise<BusinessContext | null> {
  const membership = await BusinessMembership.findOne({
    userId,
    status: "active",
  })
    .sort({ createdAt: 1 })
    .lean();

  if (!membership) {
    return null;
  }

  const business = await Business.findOne({
    _id: membership.businessId,
    status: "active",
  }).lean();

  if (!business) {
    return null;
  }

  return {
    businessId: business._id,
    role: membership.role,
    business,
  };
}

/**
 * Asserts the user may act on the business identified in the request.
 *
 * A foreign business id returns 404 rather than 403: confirming that someone
 * else's business exists is itself a leak.
 */
export async function requireBusinessAccess(
  userId: mongoose.Types.ObjectId,
  businessId: mongoose.Types.ObjectId,
): Promise<BusinessContext> {
  const membership = await BusinessMembership.findOne({
    userId,
    businessId,
    status: "active",
  }).lean();

  if (!membership) {
    throw errors.notFound("Business not found");
  }

  const business = await Business.findOne({ _id: businessId, status: "active" }).lean();
  if (!business) {
    throw errors.notFound("Business not found");
  }

  return { businessId: business._id, role: membership.role, business };
}

export interface BusinessSettingsPatch {
  name?: string;
  ownerName?: string;
  phone?: string;
  address?: string;
  logoUrl?: string;
  localeDefault?: "bn" | "en";
  allowNegativeStock?: boolean;
  defaultLowStockThresholdMilli?: number;
}

/**
 * Applies a whitelisted settings patch.
 *
 * The patch type is the whitelist — the route parses the body with a strict
 * schema that only produces these keys, so a field such as `currency` or
 * `ownerUserId` can never be reassigned from a request.
 */
export async function updateBusinessSettings(
  businessId: mongoose.Types.ObjectId,
  patch: BusinessSettingsPatch,
): Promise<BusinessDoc> {
  const updated = await Business.findOneAndUpdate(
    { _id: businessId, status: "active" },
    { $set: patch },
    { new: true },
  ).lean();

  if (!updated) {
    throw errors.notFound("Business not found");
  }

  return updated;
}
