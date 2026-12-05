import "server-only";

import { redirect } from "next/navigation";
import type { Types } from "mongoose";

import { dbConnect } from "@/server/db/mongoose";
import type { BusinessContext } from "@/server/modules/business/business.service";
import { loadPrimaryBusiness } from "@/server/modules/business/business.service";
import type { AuthUserView } from "@/server/modules/auth/auth.service";
import { requireAuth } from "@/server/shared/http/withAuth";

/**
 * Session + business resolution for Server Components.
 *
 * Every signed-in page needs the same two things and the same redirect
 * behaviour, so it lives here rather than being re-derived (and re-derived
 * inconsistently) per page.
 *
 * `redirect` signals by throwing, so it is called *outside* the try — folding
 * it into the same block would catch the redirect and mask it as an auth
 * failure.
 */
export interface PageContext {
  user: AuthUserView;
  userId: Types.ObjectId;
  business: BusinessContext;
}

export async function requirePageContext(): Promise<PageContext> {
  await dbConnect();

  let auth: Awaited<ReturnType<typeof requireAuth>> | null = null;
  try {
    auth = await requireAuth();
  } catch {
    auth = null;
  }

  if (!auth) {
    redirect("/login");
  }

  const business = await loadPrimaryBusiness(auth.userId);
  if (!business) {
    redirect("/login");
  }

  return { user: auth.user, userId: auth.userId, business };
}