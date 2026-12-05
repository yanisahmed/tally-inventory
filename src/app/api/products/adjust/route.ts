import { dbConnect } from "@/server/db/mongoose";
import { adjustProductStock } from "@/server/modules/inventory/product.service";
import { stockAdjustmentSchema } from "@/server/modules/inventory/product.schemas";
import { optionalIdempotencyKey } from "@/server/shared/http/handler";
import { handler, parseJson } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { requireAuthWithBusiness } from "@/server/shared/http/withAuth";
import { businessToday } from "@/server/shared/businessDate";

/**
 * POST /api/products/adjust
 *
 * Manual stock correction. Every adjustment appends an audited movement with a
 * reason, so a later reader can explain why a count changed instead of finding
 * stock that silently drifts.
 */
export const POST = handler(async (ctx) => {
  const input = await parseJson(ctx.request, stockAdjustmentSchema);

  // Reserved for parity with the financial POSTs; not enforced on a stock
  // adjustment, which is naturally idempotent by its movement record.
  optionalIdempotencyKey(ctx.request);

  await dbConnect();
  const auth = await requireAuthWithBusiness();

  const result = await adjustProductStock(
    { businessId: auth.business.businessId, userId: auth.userId },
    input,
    {
      businessDate: businessToday(auth.business.business.timezone),
      allowNegativeStock: auth.business.business.allowNegativeStock,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    },
  );

  return ok(result);
});