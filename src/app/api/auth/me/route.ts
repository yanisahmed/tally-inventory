import { dbConnect } from "@/server/db/mongoose";
import { loadPrimaryBusiness } from "@/server/modules/business/business.service";
import { handler } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { requireAuth } from "@/server/shared/http/withAuth";

/**
 * GET /api/auth/me
 *
 * The client's bootstrap call: who am I, and what business am I acting on.
 * `business` is null for a user who has not onboarded yet, which the UI uses
 * to route into onboarding rather than the dashboard.
 */
export const GET = handler(
  async () => {
    await dbConnect();

    const { user, userId } = await requireAuth();
    const business = await loadPrimaryBusiness(userId);

    return ok({
      user,
      business: business
        ? {
            id: String(business.business._id),
            name: business.business.name,
            currency: business.business.currency,
            timezone: business.business.timezone,
            localeDefault: business.business.localeDefault,
            role: business.role,
          }
        : null,
    });
  },
  { requireJson: false },
);
