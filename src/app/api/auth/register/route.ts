import { dbConnect } from "@/server/db/mongoose";
import { registerSchema } from "@/server/modules/auth/auth.schemas";
import { registerUser } from "@/server/modules/auth/auth.service";
import { setSessionCookie } from "@/server/modules/auth/session.cookie";
import { issueSession } from "@/server/modules/auth/session.service";
import { handler, parseJson } from "@/server/shared/http/handler";
import { created } from "@/server/shared/http/respond";
import { RATE_LIMITS, enforceRateLimit } from "@/server/shared/ratelimit";

/**
 * POST /api/auth/register
 *
 * Creates the user, their first business and the owner membership, then signs
 * them in. Rate limited per IP: account creation is the most attractive
 * endpoint for automated abuse.
 */
export const POST = handler(async (ctx) => {
  const input = await parseJson(ctx.request, registerSchema);

  await enforceRateLimit(RATE_LIMITS.register, ctx.ip);
  await dbConnect();

  const result = await registerUser({
    phoneNormalized: input.phone,
    password: input.password,
    name: input.name,
    businessName: input.businessName,
    locale: input.locale,
  });

  const session = await issueSession(result.userId, {
    userAgent: ctx.userAgent,
    ip: ctx.ip,
  });

  await setSessionCookie(session.token, session.expiresAt);

  return created({ user: result.user, business: result.business });
});
