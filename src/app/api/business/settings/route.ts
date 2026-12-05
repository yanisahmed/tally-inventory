import { dbConnect } from "@/server/db/mongoose";
import { businessSettingsPatchSchema } from "@/server/modules/business/business.schemas";
import { updateBusinessSettings } from "@/server/modules/business/business.service";
import { handler, parseJson } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { requireAuthWithBusiness } from "@/server/shared/http/withAuth";

/**
 * PATCH /api/business/settings
 *
 * Edits the current business. The business is taken from the session, not the
 * URL, so there is no business id for a caller to tamper with.
 */
export const PATCH = handler(async (ctx) => {
  const input = await parseJson(ctx.request, businessSettingsPatchSchema);

  await dbConnect();

  const auth = await requireAuthWithBusiness();

  const business = await updateBusinessSettings(auth.business.businessId, input);

  return ok({
    id: String(business._id),
    name: business.name,
    ownerName: business.ownerName,
    currency: business.currency,
    timezone: business.timezone,
    localeDefault: business.localeDefault,
    allowNegativeStock: business.allowNegativeStock,
    defaultLowStockThresholdMilli: business.defaultLowStockThresholdMilli,
  });
});
