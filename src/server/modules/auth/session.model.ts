import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Sessions.
 *
 * The cookie carries an opaque random token; this collection stores only its
 * SHA-256 hash. A database leak therefore yields nothing replayable. The TTL
 * index removes expired rows on its own, so logout and expiry need no cleanup
 * job — revocation is enforced in code and cleaned up by Mongo later.
 */

export interface SessionDoc {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  tokenHash: string;
  userAgent: string;
  ip: string;
  expiresAt: Date;
  revokedAt?: Date;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const sessionSchema = new mongoose.Schema<SessionDoc>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    userAgent: { type: String, default: "unknown" },
    ip: { type: String, default: "unknown" },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    lastSeenAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, collection: "sessions" },
);

// expireAfterSeconds: 0 means "delete at the expiresAt timestamp".
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = defineModel<SessionDoc>("Session", sessionSchema, "sessions");
