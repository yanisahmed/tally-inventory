import { dbConnect } from "@/server/db/mongoose";
import { forgotPasswordSchema } from "@/server/modules/auth/auth.schemas";
import { createPasswordResetToken } from "@/server/modules/auth/auth.service";
import { env } from "@/server/shared/env";
import { handler, parseJson } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { logger } from "@/server/shared/logger";
import { RATE_LIMITS, enforceRateLimit } from "@/server/shared/ratelimit";

/**
 * POST /api/auth/password/forgot
 *
 * Always answers with the same body, whether or not the number is registered,
 * so this endpoint cannot be used to discover who has an account.
 *
 * P0 has no SMTP provider wired up. In development the reset link is returned
 * so the flow is usable; in production it is logged for an operator to pass on
 * out-of-band until email delivery lands (see plan assumption 11).
 */
export const POST = handler(async (ctx) => {
  const input = await parseJson(ctx.request, forgotPasswordSchema);

  await enforceRateLimit(RATE_LIMITS.passwordReset, ctx.ip);
  await dbConnect();

  const result = await createPasswordResetToken(input.phone);

  const genericBody = {
    message: "If that number has an account, a reset link has been sent.",
  };

  if (!result) {
    return ok(genericBody);
  }

  const resetUrl = `${env.APP_URL}/reset-password?token=${encodeURIComponent(result.token)}`;

  if (env.isProduction) {
    // Not logged with the token: logs are neither a secure channel nor a
    // durable one. Replace with a real mailer before launch.
    logger.warn("auth.password_reset_requested", {
      detail: "No mailer configured; reset token not delivered",
    });
  } else {
    logger.info("auth.password_reset_token_dev_only", { resetUrl });
  }

  return ok({
    ...genericBody,
    // Development convenience only; never populated in production.
    ...(env.isProduction ? {} : { devResetUrl: resetUrl }),
  });
});
