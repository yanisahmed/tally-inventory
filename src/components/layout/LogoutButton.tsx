"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { apiRequest } from "@/lib/api-client";

/** Log out button. Revokes the server session, then returns to login. */
export function LogoutButton() {
  const t = useTranslations("nav");
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    await apiRequest("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      className="min-h-touch rounded-card px-1 text-sm text-muted-foreground underline underline-offset-4 disabled:opacity-60"
    >
      {t("logout")}
    </button>
  );
}