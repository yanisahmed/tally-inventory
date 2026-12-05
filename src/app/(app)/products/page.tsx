import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { ProductList, type ProductListItem } from "@/components/products/ProductList";
import { AppShell } from "@/components/layout/AppShell";
import { listProducts } from "@/server/modules/inventory/product.service";
import { businessToday } from "@/server/shared/businessDate";
import { requirePageContext } from "@/server/shared/http/pageContext";

/**
 * Products list (T-021).
 *
 * The first page is rendered on the server so the screen is populated on load
 * (important on a slow connection), then `ProductList` takes over for search,
 * filter and pagination.
 */
export default async function ProductsPage() {
  const { business, userId } = await requirePageContext();
  const t = await getTranslations();

  const scope = { businessId: business.businessId, userId };
  const firstPage = await listProducts(scope, {
    status: "active",
    page: 1,
    pageSize: 20,
    sort: "name",
  });

  const initial: ProductListItem[] = firstPage.items.map((product) => ({
    id: product.id,
    name: product.name,
    nameBn: product.nameBn,
    sku: product.sku,
    unit: product.unit,
    sellingPricePaisa: product.sellingPricePaisa,
    stockMilli: product.stockMilli,
    stockValuePaisa: product.stockValuePaisa,
    lowStockThresholdMilli: product.lowStockThresholdMilli,
    isLowStock: product.isLowStock,
    status: product.status,
  }));

  return (
    <AppShell
      businessName={business.business.name}
      title={t("products.title")}
      subtitle={businessToday(business.business.timezone)}
      actions={
        <Link
          href="/products/new"
          className="inline-flex min-h-touch items-center rounded-card bg-primary px-3 text-sm font-medium text-primary-foreground"
        >
          + {t("products.new")}
        </Link>
      }
    >
      <ProductList
        initial={initial}
        initialTotal={firstPage.total}
        initialTotalPages={firstPage.totalPages}
      />
    </AppShell>
  );
}