import { dbConnect } from "@/server/db/mongoose";
import { resetPasswordSchema } from "@/server/modules/auth/auth.schemas";
import { resetPassword } from "@/server/modules/auth/auth.service";
import { clearSessionCookie } from "@/server/modules/auth/session.cookie";
import { handler, parseJson } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { RATE_LIMITS, enforceRateLimit } from "@/server/shared/ratelimit";

/**
 * POST /api/auth/password/reset
 *
 * Consumes a single-use token, sets the new password and signs every device
 * out. Clearing the session cookie here also covers the browser doing the
 * reset, which otherwise would hold a cookie pointing at a revoked session.
 */
export const POST = handler(async (ctx) => {
  const input = await parseJson(ctx.request, resetPasswordSchema);

  await enforceRateLimit(RATE_LIMITS.passwordReset, ctx.ip);
  await dbConnect();

  await resetPassword(input.token, input.password);

  await clearSessionCookie();

  return ok({ message: "Password updated. Please sign in with your new password." });
});
