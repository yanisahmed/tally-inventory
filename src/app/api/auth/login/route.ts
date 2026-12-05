import { dbConnect } from "@/server/db/mongoose";
import { loginSchema } from "@/server/modules/auth/auth.schemas";
import { markLogin, verifyCredentials } from "@/server/modules/auth/auth.service";
import { setSessionCookie } from "@/server/modules/auth/session.cookie";
import { issueSession } from "@/server/modules/auth/session.service";
import { handler, parseJson } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { RATE_LIMITS, enforceRateLimit } from "@/server/shared/ratelimit";
import { normalizeBdPhone } from "@/server/shared/phone";

/**
 * POST /api/auth/login
 *
 * Limited per (IP, phone) pair rather than per IP alone: a shared office
 * connection should not let one person lock out the whole shop, and rate
 * limiting per IP only would let an attacker rotate IPs against one account.
 */
export const POST = handler(async (ctx) => {
  const input = await parseJson(ctx.request, loginSchema);

  const phoneKey = normalizeBdPhone(input.phone) ?? input.phone.trim().toLowerCase();
  await enforceRateLimit(RATE_LIMITS.login, `${ctx.ip}:${phoneKey}`);

  await dbConnect();

  const { user, userId } = await verifyCredentials(input.phone, input.password);

  const session = await issueSession(userId, {
    userAgent: ctx.userAgent,
    ip: ctx.ip,
  });

  await setSessionCookie(session.token, session.expiresAt);
  await markLogin(userId);

  return ok({ user });
});
