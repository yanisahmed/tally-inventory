import mongoose from "mongoose";

import { defineModel } from "@/server/db/defineModel";

/**
 * Audit log.
 *
 * Voided financial documents and changed prices must be explainable to the
 * owner and to support. This is append-only: an audit trail that can be edited
 * is not an audit trail. `before`/`after` hold the fields that changed, not a
 * whole document copy, so the log stays small.
 *
 * TTL is 400 days — comfortably beyond any dispute window while still bounded.
 */

export interface AuditLogDoc {
  _id: mongoose.Types.ObjectId;
  businessId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  /** Dotted action name, e.g. "sale.void", "product.price_change". */
  action: string;
  entityType: string;
  entityId: mongoose.Types.ObjectId;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
}

const auditLogSchema = new mongoose.Schema<AuditLogDoc>(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
    ip: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "audit_logs" },
);

auditLogSchema.index({ businessId: 1, createdAt: -1 });
auditLogSchema.index({ businessId: 1, entityType: 1, entityId: 1 });

const FOUR_HUNDRED_DAYS_SECONDS = 60 * 60 * 24 * 400;
auditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: FOUR_HUNDRED_DAYS_SECONDS });

export const AuditLog = defineModel<AuditLogDoc>("AuditLog", auditLogSchema, "audit_logs");
