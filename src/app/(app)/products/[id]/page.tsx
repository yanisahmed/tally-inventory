import Link from "next/link";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { getTranslations } from "next-intl/server";

import { AppShell } from "@/components/layout/AppShell";
import {
  ProductActions,
  StockTimeline,
  type MovementItem,
} from "@/components/products/ProductDetail";
import { getProduct, listProductMovements } from "@/server/modules/inventory/product.service";
import { AppError } from "@/server/shared/errors";
import { requirePageContext } from "@/server/shared/http/pageContext";
import { formatTaka } from "@/server/shared/money";
import { formatQuantity } from "@/server/shared/quantities";

/**
 * Product detail + movement timeline (T-023).
 *
 * The product and its history are rendered on the server; only the adjust and
 * archive actions are client-side. A missing (or foreign) id renders 404
 * rather than leaking whether another business owns it.
 */
export default async function ProductDetailPage({ params }: PageProps<"/products/[id]">) {
  const { id } = await params;
  const { business, userId, user } = await requirePageContext();
  const t = await getTranslations();

  if (!mongoose.isValidObjectId(id)) {
    notFound();
  }
  const productId = new mongoose.Types.ObjectId(id);

  const scope = { businessId: business.businessId, userId };
  const locale = user.locale;

  let product;
  let movements: MovementItem[];
  try {
    product = await getProduct(scope, productId);
    movements = (
      await listProductMovements(scope, productId, { limit: 50 })
    ).items;
  } catch (error) {
    // A foreign id is a 404 from the scoped repo; surface it as a real 404 page
    // rather than an error boundary.
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const margin =
    product.sellingPricePaisa > 0
      ? Math.round(
          ((product.sellingPricePaisa - product.costPricePaisa) / product.sellingPricePaisa) * 100,
        )
      : 0;

  return (
    <AppShell
      businessName={business.business.name}
      title={user.locale === "bn" && product.nameBn ? product.nameBn : product.name}
      subtitle={product.sku}
      actions={
        <Link
          href={`/products/${product.id}/edit`}
          className="inline-flex min-h-touch items-center rounded-card border border-border px-3 text-sm font-medium"
        >
          {t("common.edit")}
        </Link>
      }
    >
      <section className="rounded-card border border-border bg-surface p-4 shadow-sm">
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-xs text-muted-foreground">{t("products.stock")}</dt>
            <dd
              className={[
                "tabular mt-1 text-2xl font-semibold",
                product.stockMilli <= 0
                  ? "text-danger-foreground"
                  : product.isLowStock
                    ? "text-due-foreground"
                    : "text-foreground",
              ].join(" ")}
            >
              {formatQuantity(product.stockMilli, locale)}
              <span className="ml-1 text-sm font-normal text-muted-foreground">
                {product.unit}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("products.stockValue")}</dt>
            <dd className="tabular mt-1 text-2xl font-semibold">
              {formatTaka(product.stockValuePaisa, { locale })}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("products.costPrice")}</dt>
            <dd className="tabular mt-1 text-base">
              {formatTaka(product.costPricePaisa, { locale })}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("products.sellingPrice")}</dt>
            <dd className="tabular mt-1 text-base">
              {formatTaka(product.sellingPricePaisa, { locale })}
            </dd>
          </div>
        </dl>

        <p className="mt-4 border-t border-border pt-3 text-sm text-success-foreground">
          {t("products.margin")}: {margin}%
        </p>

        {product.isLowStock && product.status === "active" ? (
          <p className="mt-2 inline-block rounded-full bg-due-soft px-3 py-1 text-xs font-medium text-due-foreground">
            {t("products.lowStock")}
          </p>
        ) : null}

        {product.status === "archived" ? (
          <p className="mt-2 inline-block rounded-full bg-surface-muted px-3 py-1 text-xs font-medium text-muted-foreground">
            {t("products.filterArchived")}
          </p>
        ) : null}
      </section>

      <ProductActions productId={product.id} status={product.status} unit={product.unit} />

      <section className="space-y-2">
        <h2 className="text-base font-medium">{t("products.movements")}</h2>
        <StockTimeline movements={movements} />
      </section>
    </AppShell>
  );
}