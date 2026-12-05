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
 * Login screen.
 *
 * A server session cookie cannot be set from a Server Component, so this is a
 * client form calling the route handler. `next` is honoured after a successful
 * sign-in so the Proxy can send people back to the page they originally wanted.
 */
export default function LoginPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");

  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ApiFieldErrors>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError(null);
    setFieldErrors({});

    const form = new FormData(event.currentTarget);
    const result = await apiRequest<{ user: { name: string } }>("/api/auth/login", {
      method: "POST",
      body: {
        phone: String(form.get("phone") ?? ""),
        password: String(form.get("password") ?? ""),
      },
    });

    if (!result.ok) {
      setPending(false);
      setFieldErrors(result.error.fields ?? {});
      setFormError(
        result.error.code === "RATE_LIMITED"
          ? t("tooManyAttempts")
          : result.error.code === "NETWORK"
            ? t("genericError")
            : result.error.message,
      );
      return;
    }

    // `replace` so the back button does not return to the login form.
    router.replace(nextPath && nextPath.startsWith("/") ? nextPath : "/dashboard");
    router.refresh();
  }

  return (
    <AuthShell
      title={t("loginTitle")}
      subtitle={t("loginSubtitle")}
      footer={
        <span className="text-muted-foreground">
          {t("noAccount")}{" "}
          <Link href="/register" className="font-medium text-primary underline underline-offset-4">
            {t("register")}
          </Link>
        </span>
      }
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <ErrorBanner message={formError} />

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
          autoFocus
        />

        <FormField
          label={t("password")}
          name="password"
          type="password"
          autoComplete="current-password"
          errors={fieldErrors.password}
          required
        />

        <div className="flex justify-end">
          <Link
            href="/forgot-password"
            className="text-sm text-muted-foreground underline underline-offset-4"
          >
            {t("forgotPassword")}
          </Link>
        </div>

        <SubmitButton pending={pending} pendingLabel={t("login")}>
          {t("login")}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}