import { redirect } from "next/navigation";

import { readSessionToken } from "@/server/modules/auth/session.cookie";
import { resolveSession } from "@/server/modules/auth/session.service";

/**
 * Entry point.
 *
 * Sends a signed-in visitor to their dashboard and everyone else to login,
 * so `/` never renders an ambiguous empty page. The session check here is a
 * convenience; both destination pages verify auth independently.
 */
export default async function HomePage() {
  const token = await readSessionToken();

  if (token) {
    const session = await resolveSession(token);
    if (session) {
      redirect("/dashboard");
    }
  }

  redirect("/login");
}