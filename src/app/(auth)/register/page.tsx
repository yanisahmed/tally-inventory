"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ErrorBanner } from "@/components/forms/ErrorBanner";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { AuthShell } from "@/components/layout/AuthShell";
import { apiRequest, type ApiFieldErrors } from "@/lib/api-client";

/**
 * Registration screen.
 *
 * The password confirmation is checked client-side only. It is a typing-aid,
 * not a security control, so it is deliberately absent from the API schema —
 * sending it would only give an attacker one more field to reason about.
 */
export default function RegisterPage() {
  const t = useTranslations("auth");
  const router = useRouter();

  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ApiFieldErrors>({});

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

    const result = await apiRequest<{ user: { name: string } }>("/api/auth/register", {
      method: "POST",
      body: {
        phone: String(form.get("phone") ?? ""),
        password,
        name: String(form.get("name") ?? ""),
        businessName: String(form.get("businessName") ?? ""),
      },
    });

    if (!result.ok) {
      setPending(false);
      setFieldErrors(result.error.fields ?? {});
      setFormError(
        result.error.code === "CONFLICT"
          ? t("phoneTaken")
          : result.error.code === "RATE_LIMITED"
            ? t("tooManyAttempts")
            : result.error.message,
      );
      return;
    }

    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <AuthShell
      title={t("registerTitle")}
      subtitle={t("registerSubtitle")}
      footer={
        <span className="text-muted-foreground">
          {t("hasAccount")}{" "}
          <Link href="/login" className="font-medium text-primary underline underline-offset-4">
            {t("login")}
          </Link>
        </span>
      }
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <ErrorBanner message={formError} />

        <FormField
          label={t("businessName")}
          name="businessName"
          autoComplete="organization"
          errors={fieldErrors.businessName}
          required
          autoFocus
        />

        <FormField
          label={t("name")}
          name="name"
          autoComplete="name"
          errors={fieldErrors.name}
          required
        />

        <FormField
          label={t("phone")}
          name="phone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          placeholder={t("phonePlaceholder")}
          hint={t("phoneHint")}
          errors={fieldErrors.phone}
          required
        />

        <FormField
          label={t("password")}
          name="password"
          type="password"
          autoComplete="new-password"
          errors={fieldErrors.password}
          required
        />

        <FormField
          label={t("confirmPassword")}
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          errors={fieldErrors.confirmPassword}
          required
        />

        <SubmitButton pending={pending} pendingLabel={t("register")}>
          {t("register")}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}