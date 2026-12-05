"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ErrorBanner } from "@/components/forms/ErrorBanner";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { AuthShell } from "@/components/layout/AuthShell";
import { apiRequest, type ApiFieldErrors } from "@/lib/api-client";

/**
 * Forgot-password screen.
 *
 * The success message is the same whether or not the number is registered, so
 * the screen does not reveal which numbers have accounts.
 *
 * In development the response includes a reset link, shown here so the flow is
 * testable without an SMS/email provider. In production that field is absent.
 */
export default function ForgotPasswordPage() {
  const t = useTranslations("auth");

  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ApiFieldErrors>({});
  const [sent, setSent] = useState(false);
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError(null);
    setFieldErrors({});

    const form = new FormData(event.currentTarget);
    const result = await apiRequest<{ message: string; devResetUrl?: string }>(
      "/api/auth/password/forgot",
      { method: "POST", body: { phone: String(form.get("phone") ?? "") } },
    );

    setPending(false);

    if (!result.ok) {
      setFieldErrors(result.error.fields ?? {});
      setFormError(
        result.error.code === "RATE_LIMITED" ? t("tooManyAttempts") : t("genericError"),
      );
      return;
    }

    setSent(true);
    setDevResetUrl(result.data?.devResetUrl ?? null);
  }

  return (
    <AuthShell
      title={t("forgotTitle")}
      subtitle={t("forgotSubtitle")}
      footer={
        <Link href="/login" className="text-muted-foreground underline underline-offset-4">
          {t("back")}
        </Link>
      }
    >
      {sent ? (
        <div className="space-y-4">
          <div
            role="status"
            className="rounded-card border border-success/30 bg-success-soft px-3.5 py-3 text-sm text-success-foreground"
          >
            {t("resetSent")}
          </div>

          {devResetUrl ? (
            <div className="space-y-1 rounded-card border border-border bg-surface-muted px-3.5 py-3 text-sm">
              <p className="font-medium text-muted-foreground">{t("devResetLink")}</p>
              <Link
                href={devResetUrl}
                className="break-all text-primary underline underline-offset-4"
              >
                {devResetUrl}
              </Link>
            </div>
          ) : null}
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          <ErrorBanner message={formError} />

          <FormField
            label={t("phone")}
            name="phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            placeholder={t("phonePlaceholder")}
            errors={fieldErrors.phone}
            required
            autoFocus
          />

          <SubmitButton pending={pending} pendingLabel={t("sendResetLink")}>
            {t("sendResetLink")}
          </SubmitButton>
        </form>
      )}
    </AuthShell>
  );
}