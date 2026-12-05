import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { dbConnect, dbDisconnect } from "@/server/db/mongoose";
import type { ScopeContext } from "@/server/db/scopedRepo";
import { Category } from "@/server/modules/inventory/category.model";
import { Product } from "@/server/modules/inventory/product.model";
import {
  adjustProductStock,
  archiveProduct,
  createCategory,
  createProduct,
  getProduct,
  listCategories,
  listProductMovements,
  listProducts,
  updateProduct,
} from "@/server/modules/inventory/product.service";
import type { CreateProductInput } from "@/server/modules/inventory/product.schemas";
import { StockMovement } from "@/server/modules/inventory/stockMovement.model";

/**
 * Integration tests for the product service.
 *
 * The Phase 4 acceptance case — *চিনি* with 50 kg opening produces exactly one
 * `opening` movement and a stock of 50,000 milli — is asserted directly here.
 */

const DATE = "2026-12-05";

function context(): ScopeContext {
  return {
    businessId: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(),
  };
}

function meta() {
  return { businessDate: DATE, allowNegativeStock: false };
}

function createInput(overrides: Partial<CreateProductInput> = {}): CreateProductInput {
  return {
    name: "চিনি",
    sku: "SUGAR-1",
    unit: "kg",
    costPrice: 9500,
    sellingPrice: 12000,
    openingStock: 50_000,
    openingUnitCost: 9500,
    ...overrides,
  } as CreateProductInput;
}

beforeAll(async () => {
  await dbConnect();
  for (const model of [Product, StockMovement, Category]) {
    await model.collection.drop().catch(() => undefined);
    await model.createIndexes();
  }
});

beforeEach(async () => {
  await Promise.all([
    Product.deleteMany({}),
    StockMovement.deleteMany({}),
    Category.deleteMany({}),
  ]);
});

afterAll(async () => {
  await Promise.all([
    Product.deleteMany({}),
    StockMovement.deleteMany({}),
    Category.deleteMany({}),
  ]);
  await dbDisconnect();
});

describe("createProduct", () => {
  it("creates exactly one opening movement and the right stock and value", async () => {
    const ctx = context();
    const product = await createProduct(ctx, createInput(), meta());

    // The Phase 4 acceptance numbers.
    expect(product.stockMilli).toBe(50_000);
    expect(product.avgCostPaisa).toBe(9500);
    // 50 kg × ৳95 = ৳4,750 = 475,000 poisa.
    expect(product.stockValuePaisa).toBe(475_000);

    const movements = await StockMovement.find({ productId: product.id }).lean();
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      type: "opening",
      qtyMilli: 50_000,
      unitCostPaisa: 9500,
      balanceQtyMilliAfter: 50_000,
    });
  });

  it("creates a product with no opening stock and no movement", async () => {
    const ctx = context();
    const product = await createProduct(
      ctx,
      createInput({ openingStock: undefined, openingUnitCost: undefined }),
      meta(),
    );

    expect(product.stockMilli).toBe(0);
    expect(await StockMovement.countDocuments({ productId: product.id })).toBe(0);
  });

  it("rejects a duplicate SKU within the business", async () => {
    const ctx = context();
    await createProduct(ctx, createInput(), meta());
    await expect(createProduct(ctx, createInput({ name: "চিনি ২" }), meta())).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await Product.countDocuments({ businessId: ctx.businessId })).toBe(1);
  });

  it("allows the same SKU in a different business", async () => {
    const a = context();
    const b = context();
    await createProduct(a, createInput(), meta());
    await createProduct(b, createInput(), meta());
    expect(await Product.countDocuments({})).toBe(2);
  });

  it("rejects a foreign category id", async () => {
    const a = context();
    const b = context();
    const foreign = await createCategory(b, { name: "খাদ্য" });

    await expect(
      createProduct(a, createInput({ categoryId: new mongoose.Types.ObjectId(foreign.id) }), meta()),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("updateProduct", () => {
  it("changes price without touching stock or history", async () => {
    const ctx = context();
    const created = await createProduct(ctx, createInput(), meta());

    const updated = await updateProduct(ctx, new mongoose.Types.ObjectId(created.id), {
      sellingPrice: 13000,
    });

    expect(updated.sellingPricePaisa).toBe(13000);
    expect(updated.stockMilli).toBe(50_000);
    expect(updated.avgCostPaisa).toBe(9500);
    // A price edit must not append a movement.
    expect(await StockMovement.countDocuments({ productId: created.id })).toBe(1);
  });

  it("rejects a SKU collision with another product", async () => {
    const ctx = context();
    await createProduct(ctx, createInput({ sku: "A-1" }), meta());
    const second = await createProduct(ctx, createInput({ sku: "A-2", name: "ডাল" }), meta());

    await expect(
      updateProduct(ctx, new mongoose.Types.ObjectId(second.id), { sku: "A-1" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("returns not-found for a product in another business", async () => {
    const a = context();
    const b = context();
    const created = await createProduct(a, createInput(), meta());

    await expect(
      updateProduct(b, new mongoose.Types.ObjectId(created.id), { name: "হ্যাক" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("archive", () => {
  it("hides an archived product from the default list but keeps its history", async () => {
    const ctx = context();
    const created = await createProduct(ctx, createInput(), meta());

    await archiveProduct(ctx, new mongoose.Types.ObjectId(created.id), {});

    const active = await listProducts(ctx, {
      status: "active",
      page: 1,
      pageSize: 20,
      sort: "name",
    });
    expect(active.items).toHaveLength(0);

    const all = await listProducts(ctx, {
      status: "all",
      page: 1,
      pageSize: 20,
      sort: "name",
    });
    expect(all.items).toHaveLength(1);
    expect(all.items[0]!.status).toBe("archived");

    // History preserved: the opening movement is still there.
    expect(await StockMovement.countDocuments({ productId: created.id })).toBe(1);
  });
});

describe("listProducts", () => {
  it("filters by low stock", async () => {
    const ctx = context();
    await createProduct(
      ctx,
      createInput({ sku: "LOW", name: "কম", openingStock: 2_000, openingUnitCost: 9500 }),
      meta(),
    );
    await createProduct(
      ctx,
      createInput({ sku: "OK", name: "ঠিক", openingStock: 50_000 }),
      meta(),
    );

    const low = await listProducts(ctx, {
      status: "active",
      lowStock: "true",
      page: 1,
      pageSize: 20,
      sort: "name",
    });
    expect(low.items.map((item) => item.sku)).toEqual(["LOW"]);
  });

  it("searches by name, Bangla name and SKU", async () => {
    const ctx = context();
    await createProduct(
      ctx,
      createInput({ sku: "RICE-1", name: "Rice", nameBn: "চাল" }),
      meta(),
    );

    for (const term of ["Rice", "চাল", "RICE"]) {
      const result = await listProducts(ctx, {
        q: term,
        status: "active",
        page: 1,
        pageSize: 20,
        sort: "name",
      });
      expect(result.items).toHaveLength(1);
    }
  });

  it("paginates", async () => {
    const ctx = context();
    for (let index = 0; index < 5; index += 1) {
      await createProduct(
        ctx,
        createInput({ sku: `SKU-${index}`, name: `Product ${index}`, openingStock: 1_000 }),
        meta(),
      );
    }

    const page2 = await listProducts(ctx, {
      status: "active",
      page: 2,
      pageSize: 2,
      sort: "name",
    });
    expect(page2.items).toHaveLength(2);
    expect(page2.total).toBe(5);
    expect(page2.totalPages).toBe(3);
  });

  it("never leaks another business's products", async () => {
    const a = context();
    const b = context();
    await createProduct(a, createInput({ sku: "A-ONLY" }), meta());

    const inB = await listProducts(b, { status: "all", page: 1, pageSize: 20, sort: "name" });
    expect(inB.items).toHaveLength(0);
  });
});

describe("stock adjustment", () => {
  it("appends an adjustment movement and refreshes the cache", async () => {
    const ctx = context();
    const created = await createProduct(ctx, createInput(), meta());

    const result = await adjustProductStock(
      ctx,
      { productId: new mongoose.Types.ObjectId(created.id), quantity: -5_000, reason: "damage", note: "" },
      meta(),
    );

    expect(result.product.stockMilli).toBe(45_000);
    // Removed at the current average; the average is unchanged.
    expect(result.product.avgCostPaisa).toBe(9500);

    const movements = await StockMovement.find({ productId: created.id }).sort({ createdAt: 1 }).lean();
    expect(movements.map((movement) => movement.type)).toEqual(["opening", "adjustment"]);
    expect(movements[1]).toMatchObject({ qtyMilli: -5_000, reason: "damage", balanceQtyMilliAfter: 45_000 });
  });

  it("refuses to reduce stock below zero unless the business allows it", async () => {
    const ctx = context();
    const created = await createProduct(
      ctx,
      createInput({ openingStock: 1_000, openingUnitCost: 9500 }),
      meta(),
    );

    await expect(
      adjustProductStock(
        ctx,
        { productId: new mongoose.Types.ObjectId(created.id), quantity: -2_000, reason: "theft", note: "" },
        meta(),
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });

    expect((await getProduct(ctx, new mongoose.Types.ObjectId(created.id))).stockMilli).toBe(1_000);
  });

  it("allows negative stock when the business opts in", async () => {
    const ctx = context();
    const created = await createProduct(
      ctx,
      createInput({ openingStock: 1_000 }),
      meta(),
    );

    const result = await adjustProductStock(
      ctx,
      { productId: new mongoose.Types.ObjectId(created.id), quantity: -2_000, reason: "count_correction", note: "" },
      { businessDate: DATE, allowNegativeStock: true },
    );

    expect(result.product.stockMilli).toBe(-1_000);
  });
});

describe("movement timeline", () => {
  it("returns movements newest-first with a total", async () => {
    const ctx = context();
    const created = await createProduct(ctx, createInput(), meta());
    await adjustProductStock(
      ctx,
      { productId: new mongoose.Types.ObjectId(created.id), quantity: 2_000, reason: "count_correction", note: "" },
      meta(),
    );

    const timeline = await listProductMovements(ctx, new mongoose.Types.ObjectId(created.id));
    expect(timeline.total).toBe(2);
    expect(timeline.items[0]!.type).toBe("adjustment");
    expect(timeline.items[1]!.type).toBe("opening");
  });

  it("returns not-found for a foreign product", async () => {
    const a = context();
    const b = context();
    const created = await createProduct(a, createInput(), meta());

    await expect(
      listProductMovements(b, new mongoose.Types.ObjectId(created.id)),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("categories", () => {
  it("creates and lists categories, rejecting duplicates", async () => {
    const ctx = context();
    await createCategory(ctx, { name: "খাদ্য" });
    await expect(createCategory(ctx, { name: "খাদ্য" })).rejects.toMatchObject({ code: "CONFLICT" });

    const list = await listCategories(ctx);
    expect(list.map((category) => category.name)).toEqual(["খাদ্য"]);
  });
});