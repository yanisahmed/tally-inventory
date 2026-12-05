import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { getTranslations } from "next-intl/server";

import { AppShell } from "@/components/layout/AppShell";
import { ProductForm, type CategoryOption } from "@/components/products/ProductForm";
import {
  getProduct,
  listCategories,
} from "@/server/modules/inventory/product.service";
import { AppError } from "@/server/shared/errors";
import { requirePageContext } from "@/server/shared/http/pageContext";

/** Edit product (T-022). Stock is not editable here; use an adjustment. */
export default async function EditProductPage({ params }: PageProps<"/products/[id]/edit">) {
  const { id } = await params;
  const { business, userId } = await requirePageContext();
  const t = await getTranslations();

  if (!mongoose.isValidObjectId(id)) {
    notFound();
  }

  const scope = { businessId: business.businessId, userId };

  let product;
  try {
    product = await getProduct(scope, new mongoose.Types.ObjectId(id));
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const categories: CategoryOption[] = await listCategories(scope);

  // Poisa -> plain taka string for the input, e.g. 9500 -> "95.00".
  const toTaka = (paisa: number) => (paisa / 100).toFixed(2).replace(/\.00$/, "");

  return (
    <AppShell businessName={business.business.name} title={t("products.editTitle")}>
      <ProductForm
        mode="edit"
        productId={product.id}
        categories={categories}
        initialValues={{
          name: product.name,
          nameBn: product.nameBn ?? "",
          sku: product.sku,
          barcode: product.barcode ?? "",
          categoryId: product.categoryId ?? "",
          unit: product.unit,
          costPrice: toTaka(product.costPricePaisa),
          sellingPrice: toTaka(product.sellingPricePaisa),
          lowStockThreshold:
            product.lowStockThresholdMilli > 0
              ? (product.lowStockThresholdMilli / 1000).toString()
              : "",
        }}
      />
    </AppShell>
  );
}