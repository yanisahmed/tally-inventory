import "server-only";

import type { ClientSession, Types } from "mongoose";

import { AuditLog } from "./auditLog.model";
import type { ScopeContext } from "@/server/db/scopedRepo";

/**
 * Audit trail.
 *
 * Voided financial documents, changed prices and manual corrections must be
 * explainable to the owner and to support. `before`/`after` carry only the
 * fields that changed — a whole-document copy would bloat the log without
 * telling a reader anything extra. Recording is best-effort within the caller's
 * transaction: the audit row and the action it describes commit together, so a
 * rolled-back action leaves no audit claim behind.
 */

export interface AuditInput {
  ctx: ScopeContext;
  /** Dotted action name, e.g. `"sale.void"`, `"product.price_change"`. */
  action: string;
  entityType: string;
  entityId: Types.ObjectId;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
}

export async function recordAudit(
  input: AuditInput,
  session?: ClientSession | null,
): Promise<void> {
  await AuditLog.create(
    [
      {
        businessId: input.ctx.businessId,
        userId: input.ctx.userId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        before: input.before,
        after: input.after,
        ip: input.ip,
        userAgent: input.userAgent,
      },
    ],
    { session: session ?? undefined },
  );
}

/** Reads a business's recent audit trail, newest first. */
export async function listAuditLog(
  ctx: ScopeContext,
  options: { entityType?: string; entityId?: Types.ObjectId; limit?: number } = {},
) {
  const query: Record<string, unknown> = { businessId: ctx.businessId };
  if (options.entityType) query.entityType = options.entityType;
  if (options.entityId) query.entityId = options.entityId;

  return AuditLog.find(query)
    .sort({ createdAt: -1 })
    .limit(Math.min(options.limit ?? 50, 200))
    .lean();
}
