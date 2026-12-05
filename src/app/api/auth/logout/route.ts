import { clearSessionCookie, readSessionToken } from "@/server/modules/auth/session.cookie";
import { revokeSession } from "@/server/modules/auth/session.service";
import { handler } from "@/server/shared/http/handler";
import { noContent } from "@/server/shared/http/respond";

/**
 * POST /api/auth/logout
 *
 * Revokes the session server-side, then clears the cookie. Revocation rather
 * than cookie deletion alone: the row must stop working even if the token was
 * captured on a shared device.
 */
export const POST = handler(
  async () => {
    const token = await readSessionToken();

    if (token) {
      await revokeSession(token);
    }

    await clearSessionCookie();

    return noContent();
  },
  { requireJson: false },
);
