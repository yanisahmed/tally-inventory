import "server-only";

import type { Types } from "mongoose";

import type { AuthUserView } from "@/server/modules/auth/auth.service";
import { loadAuthContext } from "@/server/modules/auth/auth.service";
import { clearSessionCookie, readSessionToken } from "@/server/modules/auth/session.cookie";
import { resolveSession } from "@/server/modules/auth/session.service";
import type { BusinessContext } from "@/server/modules/business/business.service";
import { loadPrimaryBusiness } from "@/server/modules/business/business.service";
import { errors } from "@/server/shared/errors";

/**
 * Authentication and business scoping.
 *
 * Requests read the session from cookies via `next/headers`, so these helpers
 * work unchanged in Route Handlers and Server Components — no request object
 * has to be threaded through.
 *
 * `businessId` always comes from the session, never from a body or query, per
 * the isolation rules. A caller using `requireAuthWithBusiness` receives an
 * already-authorized business, so no caller re-derives it.
 */

export interface AuthenticatedUser {
  user: AuthUserView;
  userId: Types.ObjectId;
}

export interface AuthenticatedRequest extends AuthenticatedUser {
  business: BusinessContext;
}

/** Requires a valid session; leaves business resolution to the caller. */
export async function requireAuth(): Promise<AuthenticatedUser> {
  const token = await readSessionToken();

  if (!token) {
    throw errors.unauthenticated();
  }

  const session = await resolveSession(token);
  if (!session) {
    throw errors.unauthenticated("Your session has ended. Please sign in again.");
  }

  const auth = await loadAuthContext(session.userId);
  if (!auth) {
    // The session row outlived a suspended user; drop the cookie too.
    await clearSessionCookie();
    throw errors.unauthenticated("Your session has ended. Please sign in again.");
  }

  return { user: auth.user, userId: auth.userId };
}

/** Requires a session *and* an onboarded business. */
export async function requireAuthWithBusiness(): Promise<AuthenticatedRequest> {
  const { user, userId } = await requireAuth();

  const business = await loadPrimaryBusiness(userId);
  if (!business) {
    throw errors.forbidden("No business is associated with this account");
  }

  return { user, userId, business };
}