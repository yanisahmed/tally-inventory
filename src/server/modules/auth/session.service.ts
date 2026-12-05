import "server-only";

import mongoose from "mongoose";

import { Session } from "./session.model";
import { generateOpaqueToken, hashToken } from "@/server/shared/tokens";

/**
 * Session lifecycle.
 *
 * Sessions are opaque, hashed at rest, and revocable. Verification runs on
 * every authenticated request and is the single place that decides whether a
 * session is still valid — expired or revoked sessions are refused rather
 * than cleaned up lazily by the TTL index, which can lag.
 */

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;
/** Slide `expiresAt` at most once per hour to avoid a write per request. */
const SLIDE_INTERVAL_MS = 1000 * 60 * 60;

export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

export interface SessionContext {
  sessionId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
}

export async function issueSession(
  userId: mongoose.Types.ObjectId,
  meta: { userAgent: string; ip: string },
): Promise<IssuedSession> {
  const token = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await Session.create({
    userId,
    tokenHash: hashToken(token),
    userAgent: meta.userAgent.slice(0, 300),
    ip: meta.ip.slice(0, 100),
    expiresAt,
    lastSeenAt: new Date(),
  });

  return { token, expiresAt };
}

/**
 * Resolves a raw token to its session, or null when it is unknown, expired or
 * revoked. Never throws on a bad token: an invalid session is a normal state
 * (stale cookie), not an error condition.
 */
export async function resolveSession(token: string): Promise<SessionContext | null> {
  const session = await Session.findOne({
    tokenHash: hashToken(token),
    revokedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  }).lean();

  if (!session) {
    return null;
  }

  // Best-effort sliding expiry; a failure here must not fail the request.
  if (Date.now() - session.lastSeenAt.getTime() > SLIDE_INTERVAL_MS) {
    await Session.updateOne(
      { _id: session._id, revokedAt: { $exists: false } },
      { $set: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_TTL_MS) } },
    ).catch(() => undefined);
  }

  return { sessionId: session._id, userId: session.userId };
}

export async function revokeSession(token: string): Promise<void> {
  await Session.updateOne(
    { tokenHash: hashToken(token), revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );
}

/**
 * Revokes every active session for a user. Used after a password reset, where
 * any session an attacker already held must stop working immediately.
 */
export async function revokeAllSessionsForUser(userId: mongoose.Types.ObjectId): Promise<number> {
  const result = await Session.updateMany(
    { userId, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );
  return result.modifiedCount;
}
