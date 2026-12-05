"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ErrorBanner } from "@/components/forms/ErrorBanner";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { AuthShell } from "@/components/layout/AuthShell";
import { apiRequest, type ApiFieldErrors } from "@/lib/api-client";

/**
 * Reset-password screen.
 *
 * The token comes from the URL. It is single-use and short-lived server-side;
 * this page only carries it, so a stale link fails with a clear message rather
 * than silently doing nothing.
 */
export default function ResetPasswordPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ApiFieldErrors>({});
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError(null);
    setFieldErrors({});

    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");

    if (password !== confirmPassword) {
      setPending(false);
      setFieldErrors({ confirmPassword: [t("passwordMismatch")] });
      return;
    }

    const result = await apiRequest<{ message: string }>("/api/auth/password/reset", {
      method: "POST",
      body: { token, password },
    });

    setPending(false);

    if (!result.ok) {
      setFieldErrors(result.error.fields ?? {});
      setFormError(
        result.error.code === "RATE_LIMITED" ? t("tooManyAttempts") : result.error.message,
      );
      return;
    }

    setDone(true);
    // Give the confirmation a moment to be read before moving on.
    setTimeout(() => router.replace("/login"), 1200);
  }

  if (!token) {
    return (
      <AuthShell title={t("resetTitle")}>
        <div
          role="alert"
          className="rounded-card border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm text-danger-foreground"
        >
          {t("tokenMissing")}
        </div>
        <Link
          href="/forgot-password"
          className="text-center text-sm text-primary underline underline-offset-4"
        >
          {t("sendResetLink")}
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t("resetTitle")}
      footer={
        <Link href="/login" className="text-muted-foreground underline underline-offset-4">
          {t("back")}
        </Link>
      }
    >
      {done ? (
        <div
          role="status"
          className="rounded-card border border-success/30 bg-success-soft px-3.5 py-3 text-sm text-success-foreground"
        >
          {t("resetDone")}
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          <ErrorBanner message={formError} />

          <FormField
            label={t("newPassword")}
            name="password"
            type="password"
            autoComplete="new-password"
            errors={fieldErrors.password}
            required
            autoFocus
          />

          <FormField
            label={t("confirmPassword")}
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            errors={fieldErrors.confirmPassword}
            required
          />

          <SubmitButton pending={pending} pendingLabel={t("resetPassword")}>
            {t("resetPassword")}
          </SubmitButton>
        </form>
      )}
    </AuthShell>
  );
}