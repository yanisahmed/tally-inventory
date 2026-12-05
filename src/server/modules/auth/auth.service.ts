import "server-only";

import mongoose from "mongoose";

import { hashPassword, needsRehash, verifyAgainstDummy, verifyPassword } from "./password";
import { revokeAllSessionsForUser } from "./session.service";
import { User, type UserDoc } from "./user.model";
import { Business } from "@/server/modules/business/business.model";
import { BusinessMembership } from "@/server/modules/business/membership.model";
import { withTransaction } from "@/server/db/transaction";
import { env } from "@/server/shared/env";
import { errors } from "@/server/shared/errors";
import { logger } from "@/server/shared/logger";
import { normalizeBdPhone } from "@/server/shared/phone";
import { generateOpaqueToken, hashToken } from "@/server/shared/tokens";

/**
 * Authentication and business onboarding.
 *
 * Registration creates the user, their first business and the owner
 * membership in one transaction: a user without a business would be unable to
 * do anything, and a business without a membership would be invisible to
 * authorization. Either all three exist or none do.
 */

const RESET_TOKEN_TTL_MS = 1000 * 60 * 30;

export interface RegisterParams {
  phoneNormalized: string;
  password: string;
  name: string;
  businessName: string;
  locale?: "bn" | "en";
}

export interface AuthUserView {
  id: string;
  name: string;
  phone: string;
  locale: "bn" | "en";
}

export interface BusinessView {
  id: string;
  name: string;
  currency: "BDT";
  timezone: string;
}

export interface RegisterResult {
  user: AuthUserView;
  userId: mongoose.Types.ObjectId;
  business: BusinessView;
}

export async function registerUser(params: RegisterParams): Promise<RegisterResult> {
  /**
   * Fail fast on an existing account, before the expensive hash and before
   * opening a transaction.
   *
   * This is a convenience, not the safety net: two concurrent registrations
   * can both pass this check, and only the unique index stops the second from
   * committing (the duplicate-key branch below catches that). The pre-check
   * exists so the common case — one person submitting twice, or a real repeat
   * signup — gets a clean 409 without paying for argon2 and a transaction.
   */
  const existing = await User.exists({ phoneNormalized: params.phoneNormalized });
  if (existing) {
    throw errors.conflict("An account already exists with this mobile number.");
  }

  const passwordHash = await hashPassword(params.password);
  const locale = params.locale ?? "bn";

  try {
    return await withTransaction(async (session) => {
      const [user] = await User.create(
        [
          {
            phone: params.phoneNormalized,
            phoneNormalized: params.phoneNormalized,
            passwordHash,
            name: params.name,
            locale,
            status: "active",
          },
        ],
        { session },
      );

      const [business] = await Business.create(
        [
          {
            ownerUserId: user._id,
            name: params.businessName,
            ownerName: params.name,
            phone: params.phoneNormalized,
            currency: "BDT",
            timezone: env.DEFAULT_TIMEZONE,
            localeDefault: locale,
            allowNegativeStock: false,
            defaultLowStockThresholdMilli: 5000,
            maxBackdateDays: env.MAX_BACKDATE_DAYS,
            status: "active",
          },
        ],
        { session },
      );

      await BusinessMembership.create(
        [
          {
            businessId: business._id,
            userId: user._id,
            role: "owner",
            status: "active",
            acceptedAt: new Date(),
            permissions: [],
          },
        ],
        { session },
      );

      return {
        user: toUserView(user),
        userId: user._id,
        business: toBusinessView(business),
      };
    });
  } catch (error) {
    // The unique index on phoneNormalized is the real guard against a race
    // between two concurrent registrations; translate it into a 409 rather
    // than leaking a duplicate-key driver error.
    if (isDuplicateKeyError(error)) {
      throw errors.conflict("An account already exists with this mobile number.");
    }
    throw error;
  }
}

export interface LoginResult {
  user: AuthUserView;
  userId: mongoose.Types.ObjectId;
}

/**
 * Verifies credentials.
 *
 * Both failure modes — unknown phone and wrong password — throw the same
 * error, and the unknown-phone path still performs an argon2 verification so
 * response time cannot reveal whether an account exists.
 */
export async function verifyCredentials(
  rawPhone: string,
  password: string,
): Promise<LoginResult> {
  const phoneNormalized = normalizeBdPhone(rawPhone);

  if (phoneNormalized === null) {
    await verifyAgainstDummy(password);
    throw errors.unauthenticated("Mobile number or password is incorrect.");
  }

  const user = await User.findOne({ phoneNormalized, status: "active" }).select("+passwordHash");

  if (!user) {
    await verifyAgainstDummy(password);
    throw errors.unauthenticated("Mobile number or password is incorrect.");
  }

  const valid = await verifyPassword(user.passwordHash, password);

  if (!valid) {
    throw errors.unauthenticated("Mobile number or password is incorrect.");
  }

  // Transparent upgrade when the hashing policy has been raised.
  if (needsRehash(user.passwordHash)) {
    const rehashed = await hashPassword(password);
    await User.updateOne({ _id: user._id }, { $set: { passwordHash: rehashed } });
    logger.info("auth.password_rehashed", { userId: String(user._id) });
  }

  return { user: toUserView(user), userId: user._id };
}

export async function markLogin(userId: mongoose.Types.ObjectId): Promise<void> {
  await User.updateOne({ _id: userId }, { $set: { lastLoginAt: new Date() } });
}

/** Creates a single-use reset token, returning the raw value to email/display. */
export async function createPasswordResetToken(
  rawPhone: string,
): Promise<{ token: string; userId: mongoose.Types.ObjectId } | null> {
  const phoneNormalized = normalizeBdPhone(rawPhone);
  if (phoneNormalized === null) {
    return null;
  }

  const user = await User.findOne({ phoneNormalized, status: "active" }).lean();
  if (!user) {
    return null;
  }

  const token = generateOpaqueToken(32);

  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        resetTokenHash: hashToken(token),
        resetTokenExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      },
    },
  );

  return { token, userId: user._id };
}

/**
 * Consumes a reset token and sets a new password.
 *
 * Every existing session is revoked in the same operation: if an attacker had
 * a live session, a password reset must end it, not leave it running.
 */
export async function resetPassword(rawToken: string, newPassword: string): Promise<void> {
  const tokenHash = hashToken(rawToken);

  const user = await User.findOne({
    resetTokenHash: tokenHash,
    resetTokenExpiresAt: { $gt: new Date() },
  }).select("+resetTokenHash +resetTokenExpiresAt");

  if (!user) {
    throw errors.validation("This reset link is invalid or has expired.");
  }

  const passwordHash = await hashPassword(newPassword);

  await User.updateOne(
    { _id: user._id, resetTokenHash: tokenHash },
    {
      $set: { passwordHash, passwordChangedAt: new Date() },
      // Clear the token so the link cannot be replayed.
      $unset: { resetTokenHash: "", resetTokenExpiresAt: "" },
    },
  );

  await revokeAllSessionsForUser(user._id);
}

export async function findUserById(userId: mongoose.Types.ObjectId): Promise<UserDoc | null> {
  return User.findById(userId).lean();
}

export interface AuthContext {
  user: AuthUserView;
  userId: mongoose.Types.ObjectId;
}

/** Resolves the requesting user from a user id, refusing suspended accounts. */
export async function loadAuthContext(
  userId: mongoose.Types.ObjectId,
): Promise<AuthContext | null> {
  const user = await User.findOne({ _id: userId, status: "active" }).lean();
  if (!user) {
    return null;
  }
  return { user: toUserView(user), userId: user._id };
}

function toUserView(user: UserDoc): AuthUserView {
  return {
    id: String(user._id),
    name: user.name,
    phone: user.phoneNormalized,
    locale: user.locale,
  };
}

function toBusinessView(business: {
  _id: mongoose.Types.ObjectId;
  name: string;
  currency: "BDT";
  timezone: string;
}): BusinessView {
  return {
    id: String(business._id),
    name: business.name,
    currency: business.currency,
    timezone: business.timezone,
  };
}

/**
 * Detects a duplicate-key failure anywhere in the cause chain.
 *
 * `withTransaction` wraps whatever the driver threw in a TransactionError, so
 * checking only the top-level error would miss the E11000 underneath and turn
 * a duplicate registration into a 500 instead of a 409.
 */
function isDuplicateKeyError(error: unknown): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (typeof current === "object" && current !== null) {
      const candidate = current as { code?: number; cause?: unknown };
      if (candidate.code === 11000) {
        return true;
      }
      current = candidate.cause;
    } else {
      return false;
    }
  }

  return false;
}
