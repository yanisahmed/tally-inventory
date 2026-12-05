"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { ErrorBanner } from "@/components/forms/ErrorBanner";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { apiRequest } from "@/lib/api-client";
import { formatQuantity } from "@/server/shared/quantities";

/**
 * Product actions + stock timeline (T-023).
 *
 * Adjusting stock and archiving are the two write actions on a product. Both
 * live here so the detail page can stay a Server Component and render the
 * product and its history on first paint.
 */

export interface MovementItem {
  id: string;
  type: string;
  qtyMilli: number;
  unitCostPaisa: number;
  balanceQtyMilliAfter: number;
  refType: string;
  reason?: string;
  note?: string;
  businessDate: string;
  createdAt: string;
}

const REASONS = ["damage", "theft", "count_correction", "expiry", "other"] as const;

export function StockTimeline({ movements }: { movements: MovementItem[] }) {
  const t = useTranslations("products");
  const locale = useLocale() as "bn" | "en";

  if (movements.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{t("emptyTitle")}</p>;
  }

  return (
    <ol className="flex flex-col gap-2">
      {movements.map((movement) => {
        const positive = movement.qtyMilli > 0;
        return (
          <li
            key={movement.id}
            className="flex items-start justify-between gap-3 rounded-card border border-border bg-surface p-3"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                {t(`movement.${movement.type}` as "movement.opening")}
              </p>
              <p className="text-xs text-muted-foreground">
                {movement.businessDate}
                {movement.reason
                  ? ` · ${t(`reason.${movement.reason}` as "reason.other")}`
                  : ""}
                {movement.note ? ` · ${movement.note}` : ""}
              </p>
              <p className="tabular text-xs text-muted-foreground">
                {t("balanceAfter")}: {formatQuantity(movement.balanceQtyMilliAfter, locale)}
              </p>
            </div>
            <span
              className={[
                "tabular shrink-0 text-sm font-medium",
                positive ? "text-success-foreground" : "text-danger-foreground",
              ].join(" ")}
            >
              {positive ? "+" : ""}
              {formatQuantity(movement.qtyMilli, locale)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function ProductActions({
  productId,
  status,
  unit,
}: {
  productId: string;
  status: "active" | "archived";
  unit: string;
}) {
  const t = useTranslations("products");
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<(typeof REASONS)[number]>("count_correction");
  const [note, setNote] = useState("");

  async function onAdjust(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const result = await apiRequest("/api/products/adjust", {
      method: "POST",
      body: { productId, quantity, reason, note },
    });

    if (!result.ok) {
      setPending(false);
      setError(result.error.message);
      return;
    }

    setPending(false);
    setOpen(false);
    setQuantity("");
    setNote("");
    router.refresh();
  }

  async function onArchive() {
    if (!window.confirm(t("archiveConfirm"))) {
      return;
    }
    setPending(true);
    const result = await apiRequest(`/api/products/${productId}`, { method: "DELETE" });
    setPending(false);
    if (result.ok) {
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? <ErrorBanner message={error} /> : null}

      {open ? (
        <form onSubmit={onAdjust} className="flex flex-col gap-3 rounded-card border border-border p-3.5">
          <FormField
            label={t("adjustQuantity")}
            name="quantity"
            inputMode="decimal"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            hint={t("adjustQuantityHint")}
            required
            autoFocus
          />

          <div className="space-y-1.5">
            <label htmlFor="reason" className="block text-sm font-medium">
              {t("adjustReason")}
            </label>
            <select
              id="reason"
              value={reason}
              onChange={(event) => setReason(event.target.value as (typeof REASONS)[number])}
              className="min-h-touch w-full rounded-card border border-border-strong bg-surface px-3 text-base"
            >
              {REASONS.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {t(`reason.${candidate}` as "reason.other")}
                </option>
              ))}
            </select>
          </div>

          <FormField
            label={t("adjustNote")}
            name="note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />

          <div className="flex gap-2">
            <SubmitButton pending={pending} pendingLabel={t("common.saving")}>
              {t("adjustTitle")}
            </SubmitButton>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="min-h-touch w-full rounded-card border border-border px-4 text-sm"
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-touch w-full rounded-card border border-border bg-surface px-4 text-sm font-medium"
        >
          {t("adjustStock")} ({unit})
        </button>
      )}

      {status === "active" ? (
        <button
          type="button"
          onClick={onArchive}
          disabled={pending}
          className="min-h-touch w-full rounded-card border border-danger/30 bg-danger-soft px-4 text-sm font-medium text-danger-foreground disabled:opacity-60"
        >
          {t("archive")}
        </button>
      ) : null}
    </div>
  );
}