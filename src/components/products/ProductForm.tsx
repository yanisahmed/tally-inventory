"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { ErrorBanner } from "@/components/forms/ErrorBanner";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { apiRequest, type ApiFieldErrors } from "@/lib/api-client";
import { formatTaka, parseTakaToPaisa } from "@/server/shared/money";
import { UNITS } from "@/server/shared/quantities";

/**
 * Product form (T-022).
 *
 * One form serves create and edit. In edit mode the opening-stock fields are
 * hidden: stock is not editable, only adjustable (which writes an audited
 * movement) — so a price edit can never quietly restate inventory.
 *
 * The margin preview recomputes from the raw inputs as the owner types, so the
 * profit on a product is visible before it is saved.
 */

export interface CategoryOption {
  id: string;
  name: string;
  nameBn?: string;
}

export interface ProductFormValues {
  name: string;
  nameBn: string;
  sku: string;
  barcode: string;
  categoryId: string;
  unit: string;
  costPrice: string;
  sellingPrice: string;
  lowStockThreshold: string;
  openingStock: string;
  openingUnitCost: string;
}

function emptyValues(): ProductFormValues {
  return {
    name: "",
    nameBn: "",
    sku: "",
    barcode: "",
    categoryId: "",
    unit: "piece",
    costPrice: "",
    sellingPrice: "",
    lowStockThreshold: "",
    openingStock: "",
    openingUnitCost: "",
  };
}

export function ProductForm({
  mode,
  productId,
  categories,
  initialValues,
}: {
  mode: "create" | "edit";
  productId?: string;
  categories: CategoryOption[];
  initialValues?: Partial<ProductFormValues>;
}) {
  const t = useTranslations();
  const locale = useLocale() as "bn" | "en";
  const router = useRouter();

  const [values, setValues] = useState<ProductFormValues>({
    ...emptyValues(),
    ...initialValues,
  });
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ApiFieldErrors>({});

  function set<K extends keyof ProductFormValues>(key: K, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }

  // Margin preview. A failed parse (empty or partial input) shows nothing
  // rather than a misleading zero.
  let marginText: string | null = null;
  let marginPercent: string | null = null;
  try {
    const cost = parseTakaToPaisa(values.costPrice || "0");
    const selling = parseTakaToPaisa(values.sellingPrice || "0");
    if (selling > 0 && values.sellingPrice.trim() !== "") {
      marginText = formatTaka(selling - cost, { locale });
      marginPercent = `${Math.round(((selling - cost) / selling) * 100)}%`;
    }
  } catch {
    marginText = null;
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError(null);
    setFieldErrors({});

    const body: Record<string, string> = {
      name: values.name,
      unit: values.unit,
      costPrice: values.costPrice || "0",
      sellingPrice: values.sellingPrice,
    };
    if (values.nameBn) body.nameBn = values.nameBn;
    if (values.sku) body.sku = values.sku;
    if (values.barcode) body.barcode = values.barcode;
    if (values.categoryId) body.categoryId = values.categoryId;
    if (values.lowStockThreshold) body.lowStockThreshold = values.lowStockThreshold;

    if (mode === "create") {
      if (values.openingStock) body.openingStock = values.openingStock;
      if (values.openingUnitCost) body.openingUnitCost = values.openingUnitCost;
    }

    const result = await apiRequest<{ id: string }>(
      mode === "create" ? "/api/products" : `/api/products/${productId}`,
      { method: mode === "create" ? "POST" : "PATCH", body },
    );

    if (!result.ok) {
      setPending(false);
      setFieldErrors(result.error.fields ?? {});
      setFormError(result.error.message);
      return;
    }

    router.push(`/products/${result.data.id}`);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      <ErrorBanner message={formError} />

      <FormField
        label={t("products.name")}
        name="name"
        value={values.name}
        onChange={(event) => set("name", event.target.value)}
        errors={fieldErrors.name}
        required
        autoFocus
      />

      <FormField
        label={t("products.nameBn")}
        name="nameBn"
        value={values.nameBn}
        onChange={(event) => set("nameBn", event.target.value)}
        errors={fieldErrors.nameBn}
      />

      <div className="grid grid-cols-2 gap-3">
        <FormField
          label={t("products.sku")}
          name="sku"
          value={values.sku}
          onChange={(event) => set("sku", event.target.value)}
          errors={fieldErrors.sku}
          hint={mode === "create" ? t("common.optional") : undefined}
        />
        <FormField
          label={t("products.barcode")}
          name="barcode"
          inputMode="numeric"
          value={values.barcode}
          onChange={(event) => set("barcode", event.target.value)}
          errors={fieldErrors.barcode}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="unit" className="block text-sm font-medium">
            {t("products.unit")}
          </label>
          <select
            id="unit"
            name="unit"
            value={values.unit}
            onChange={(event) => set("unit", event.target.value)}
            className="min-h-touch w-full rounded-card border border-border-strong bg-surface px-3 text-base"
          >
            {UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {t(`units.${unit}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="categoryId" className="block text-sm font-medium">
            {t("products.category")}
          </label>
          <select
            id="categoryId"
            name="categoryId"
            value={values.categoryId}
            onChange={(event) => set("categoryId", event.target.value)}
            className="min-h-touch w-full rounded-card border border-border-strong bg-surface px-3 text-base"
          >
            <option value="">{t("products.noCategory")}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {locale === "bn" && category.nameBn ? category.nameBn : category.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <FormField
          label={t("products.costPrice")}
          name="costPrice"
          inputMode="decimal"
          value={values.costPrice}
          onChange={(event) => set("costPrice", event.target.value)}
          errors={fieldErrors.costPrice}
        />
        <FormField
          label={t("products.sellingPrice")}
          name="sellingPrice"
          inputMode="decimal"
          value={values.sellingPrice}
          onChange={(event) => set("sellingPrice", event.target.value)}
          errors={fieldErrors.sellingPrice}
          required
        />
      </div>

      {marginText ? (
        <p className="rounded-card bg-success-soft px-3 py-2 text-sm text-success-foreground">
          {t("products.margin")}: {marginText} ({marginPercent})
        </p>
      ) : null}

      {mode === "create" ? (
        <fieldset className="space-y-3 rounded-card border border-border p-3.5">
          <legend className="px-1 text-sm font-medium">{t("products.openingStock")}</legend>
          <div className="grid grid-cols-2 gap-3">
            <FormField
              label={t("products.openingStock")}
              name="openingStock"
              inputMode="decimal"
              value={values.openingStock}
              onChange={(event) => set("openingStock", event.target.value)}
              errors={fieldErrors.openingStock}
            />
            <FormField
              label={t("products.openingUnitCost")}
              name="openingUnitCost"
              inputMode="decimal"
              value={values.openingUnitCost}
              onChange={(event) => set("openingUnitCost", event.target.value)}
              errors={fieldErrors.openingUnitCost}
              hint={t("common.optional")}
            />
          </div>
        </fieldset>
      ) : null}

      <FormField
        label={t("products.lowStockThreshold")}
        name="lowStockThreshold"
        inputMode="decimal"
        value={values.lowStockThreshold}
        onChange={(event) => set("lowStockThreshold", event.target.value)}
        errors={fieldErrors.lowStockThreshold}
        hint={t("common.optional")}
      />

      <SubmitButton pending={pending} pendingLabel={t("common.saving")}>
        {t("products.saveProduct")}
      </SubmitButton>
    </form>
  );
}