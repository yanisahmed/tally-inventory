import { getTranslations } from "next-intl/server";

import { ProductForm, type CategoryOption } from "@/components/products/ProductForm";
import { AppShell } from "@/components/layout/AppShell";
import { listCategories } from "@/server/modules/inventory/product.service";
import { requirePageContext } from "@/server/shared/http/pageContext";

/** Add a product (T-022). */
export default async function NewProductPage() {
  const { business, userId } = await requirePageContext();
  const t = await getTranslations();

  const categories: CategoryOption[] = await listCategories({
    businessId: business.businessId,
    userId,
  });

  return (
    <AppShell
      businessName={business.business.name}
      title={t("products.newTitle")}
    >
      <ProductForm mode="create" categories={categories} />
    </AppShell>
  );
}