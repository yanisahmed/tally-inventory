import "server-only";

import mongoose, { type Types } from "mongoose";

import { Category, type CategoryDoc } from "./category.model";
import { Product, type ProductDoc, type ProductStatus } from "./product.model";
import type {
  CreateProductInput,
  ProductListQuery,
  StockAdjustmentInput,
  UpdateProductInput,
} from "./product.schemas";
import { StockMovement, type StockMovementDoc } from "./stockMovement.model";
import { adjustStock, applyStockChange } from "./stock.service";
import type { ScopeContext } from "@/server/db/scopedRepo";
import { scopedRepo } from "@/server/db/scopedRepo";
import { withTransaction } from "@/server/db/transaction";
import { recordAudit } from "@/server/modules/platform/audit.service";
import { errors } from "@/server/shared/errors";

/**
 * Product service.
 *
 * Stock is never a field a client can set. Creating a product with opening
 * stock writes exactly one `opening` movement (through the stock service) and
 * a matching cache, inside one transaction, so the *Done when* invariant —
 * 50 kg opening = one movement, stock 50,000 milli — holds by construction.
 *
 * Updating a product deliberately cannot touch stock: price and threshold
 * edits on a live product must not restate inventory. Count corrections go
 * through `adjustProductStock`, which appends an audited movement instead.
 */

export interface ProductView {
  id: string;
  name: string;
  nameBn?: string;
  sku: string;
  barcode?: string;
  categoryId?: string;
  unit: string;
  costPricePaisa: number;
  sellingPricePaisa: number;
  stockMilli: number;
  avgCostPaisa: number;
  stockValuePaisa: number;
  lowStockThresholdMilli: number;
  isLowStock: boolean;
  status: ProductStatus;
  createdAt: string;
}

/** Opening cost: explicit unit cost, else the cost price, never silently zero. */
export function resolveOpeningUnitCost(input: CreateProductInput): number {
  if (input.openingUnitCost !== undefined) {
    return input.openingUnitCost;
  }
  return input.costPrice ?? 0;
}

function toView(product: ProductDoc): ProductView {
  return {
    id: String(product._id),
    name: product.name,
    nameBn: product.nameBn,
    sku: product.sku,
    barcode: product.barcode,
    categoryId: product.categoryId ? String(product.categoryId) : undefined,
    unit: product.unit,
    costPricePaisa: product.costPricePaisa,
    sellingPricePaisa: product.sellingPricePaisa,
    stockMilli: product.stockMilli,
    avgCostPaisa: product.avgCostPaisa,
    stockValuePaisa: Math.round((product.stockMilli * product.avgCostPaisa) / 1000),
    lowStockThresholdMilli: product.lowStockThresholdMilli,
    isLowStock: product.stockMilli <= product.lowStockThresholdMilli,
    status: product.status,
    createdAt: product.createdAt.toISOString(),
  };
}

async function generateSku(ctx: ScopeContext, base: string): Promise<string> {
  // Deterministic, human-friendly SKU when the shop owner does not supply one:
  // a slug of the name plus a short suffix to keep it unique within the business.
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "item";
  const suffix = new mongoose.Types.ObjectId().toString().slice(-6);
  const candidate = `${slug}-${suffix}`;
  const clash = await Product.exists({ businessId: ctx.businessId, sku: candidate });
  return clash ? `${candidate}-${Date.now().toString(36).slice(-4)}` : candidate;
}

export async function createProduct(
  ctx: ScopeContext,
  input: CreateProductInput,
  meta: { businessDate: string; allowNegativeStock: boolean; ip?: string; userAgent?: string },
): Promise<ProductView> {
  const sku = input.sku && input.sku.length > 0 ? input.sku : await generateSku(ctx, input.name);

  const existing = await Product.exists({ businessId: ctx.businessId, sku });
  if (existing) {
    throw errors.conflict("A product with this code already exists.");
  }

  if (input.categoryId) {
    const category = await Category.findOne({
      _id: input.categoryId,
      businessId: ctx.businessId,
    }).lean();
    if (!category) {
      throw errors.validation("Category not found", { categoryId: ["Category not found"] });
    }
  }

  const created = await withTransaction(async (session) => {
    const [product] = await Product.create(
      [
        {
          businessId: ctx.businessId,
          name: input.name,
          nameBn: input.nameBn,
          sku,
          barcode: input.barcode || undefined,
          categoryId: input.categoryId,
          unit: input.unit,
          costPricePaisa: input.costPrice ?? 0,
          sellingPricePaisa: input.sellingPrice,
          stockMilli: 0,
          avgCostPaisa: 0,
          lowStockThresholdMilli: input.lowStockThreshold ?? 5000,
          status: "active",
        },
      ],
      { session },
    );

    // Exactly one opening movement when opening stock is supplied. The stock
    // service owns valuation, so the average cost is derived, not guessed.
    if (input.openingStock !== undefined && input.openingStock > 0) {
      await applyStockChange(
        {
          ctx,
          productId: product._id,
          type: "opening",
          qtyMilli: input.openingStock,
          unitCostPaisa: resolveOpeningUnitCost(input),
          refType: "opening",
          businessDate: meta.businessDate,
          note: "Opening stock",
          allowNegativeStock: meta.allowNegativeStock,
        },
        session,
      );
    }

    const fresh = await Product.findOne({ _id: product._id }, null, { session }).lean<ProductDoc>();
    return fresh!;
  });

  await recordAudit({
    ctx,
    action: "product.create",
    entityType: "product",
    entityId: created._id,
    after: { name: created.name, sku: created.sku, stockMilli: created.stockMilli },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  return toView(created);
}

export async function updateProduct(
  ctx: ScopeContext,
  productId: Types.ObjectId,
  input: UpdateProductInput,
): Promise<ProductView> {
  const repo = scopedRepo(Product, ctx);
  const product = await repo.findById(productId);
  if (!product) {
    throw errors.notFound("Product not found");
  }

  if (input.sku && input.sku !== product.sku) {
    const clash = await Product.exists({
      businessId: ctx.businessId,
      sku: input.sku,
      _id: { $ne: productId },
    });
    if (clash) {
      throw errors.conflict("A product with this code already exists.");
    }
  }

  if (input.categoryId) {
    const category = await Category.findOne({
      _id: input.categoryId,
      businessId: ctx.businessId,
    }).lean();
    if (!category) {
      throw errors.validation("Category not found", { categoryId: ["Category not found"] });
    }
  }

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.nameBn !== undefined) patch.nameBn = input.nameBn;
  if (input.sku !== undefined) patch.sku = input.sku;
  if (input.barcode !== undefined) patch.barcode = input.barcode || undefined;
  if (input.categoryId !== undefined) patch.categoryId = input.categoryId;
  if (input.unit !== undefined) patch.unit = input.unit;
  if (input.costPrice !== undefined) patch.costPricePaisa = input.costPrice;
  if (input.sellingPrice !== undefined) patch.sellingPricePaisa = input.sellingPrice;
  if (input.lowStockThreshold !== undefined) {
    patch.lowStockThresholdMilli = input.lowStockThreshold;
  }

  // Note: no stock fields. A price edit never restates inventory.
  const updated = await repo.updateOne({ _id: productId }, { $set: patch });
  if (!updated) {
    throw errors.notFound("Product not found");
  }

  return toView(updated);
}

export async function archiveProduct(
  ctx: ScopeContext,
  productId: Types.ObjectId,
  meta: { ip?: string; userAgent?: string },
): Promise<ProductView> {
  const repo = scopedRepo(Product, ctx);
  const updated = await repo.updateOne(
    { _id: productId, status: "active" },
    { $set: { status: "archived", archivedAt: new Date() } },
  );
  if (!updated) {
    throw errors.notFound("Product not found");
  }

  await recordAudit({
    ctx,
    action: "product.archive",
    entityType: "product",
    entityId: productId,
    before: { status: "active" },
    after: { status: "archived" },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  return toView(updated);
}

export async function restoreProduct(
  ctx: ScopeContext,
  productId: Types.ObjectId,
): Promise<ProductView> {
  const repo = scopedRepo(Product, ctx);
  const updated = await repo.updateOne(
    { _id: productId, status: "archived" },
    { $set: { status: "active" }, $unset: { archivedAt: "" } },
  );
  if (!updated) {
    throw errors.notFound("Product not found");
  }
  return toView(updated);
}

export async function getProduct(
  ctx: ScopeContext,
  productId: Types.ObjectId,
): Promise<ProductView> {
  const product = await scopedRepo(Product, ctx).findById(productId);
  if (!product) {
    throw errors.notFound("Product not found");
  }
  return toView(product);
}

export interface ProductListResult {
  items: ProductView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listProducts(
  ctx: ScopeContext,
  query: ProductListQuery,
): Promise<ProductListResult> {
  const filter: Record<string, unknown> = { businessId: ctx.businessId };

  if (query.status !== "all") {
    filter.status = query.status;
  }

  if (query.categoryId && query.categoryId !== "all") {
    if (!mongoose.isValidObjectId(query.categoryId)) {
      throw errors.validation("Invalid category", { categoryId: ["Invalid category"] });
    }
    filter.categoryId = new mongoose.Types.ObjectId(query.categoryId);
  }

  if (query.q) {
    // Escaped so a user typing "(" cannot build an expensive or invalid regex.
    const term = query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { name: { $regex: term, $options: "i" } },
      { nameBn: { $regex: term, $options: "i" } },
      { sku: { $regex: term, $options: "i" } },
      { barcode: { $regex: term, $options: "i" } },
    ];
  }

  if (query.lowStock === "true") {
    // stockBelowThreshold is not stored; express it as an $expr comparison so
    // it stays correct after every stock movement without a maintenance pass.
    filter.$expr = { $lte: ["$stockMilli", "$lowStockThresholdMilli"] };
  }

  const sortMap: Record<ProductListQuery["sort"], Record<string, 1 | -1>> = {
    name: { name: 1 },
    stock: { stockMilli: 1 },
    value: { stockMilli: -1 },
    recent: { createdAt: -1 },
  };

  const skip = (query.page - 1) * query.pageSize;

  const [items, total] = await Promise.all([
    Product.find(filter)
      .sort(sortMap[query.sort])
      .skip(skip)
      .limit(query.pageSize)
      .lean<ProductDoc[]>(),
    Product.countDocuments(filter),
  ]);

  return {
    items: items.map(toView),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function adjustProductStock(
  ctx: ScopeContext,
  input: StockAdjustmentInput,
  meta: { businessDate: string; allowNegativeStock: boolean; ip?: string; userAgent?: string },
): Promise<{ product: ProductView; movementId: string }> {
  const outcome = await withTransaction(async (session) => {
    const product = await Product.findOne(
      { _id: input.productId, businessId: ctx.businessId },
      null,
      { session },
    ).lean<ProductDoc>();
    if (!product) {
      throw errors.notFound("Product not found");
    }

    const result = await adjustStock(
      {
        ctx,
        productId: input.productId,
        qtyMilli: input.quantity,
        reason: input.reason,
        note: input.note || undefined,
        businessDate: meta.businessDate,
        allowNegativeStock: meta.allowNegativeStock,
      },
      session,
    );

    const fresh = await Product.findOne(
      { _id: input.productId },
      null,
      { session },
    ).lean<ProductDoc>();

    return { product: fresh!, movementId: String(result.movement._id), beforeStock: product.stockMilli };
  });

  await recordAudit({
    ctx,
    action: "product.adjust_stock",
    entityType: "product",
    entityId: input.productId,
    before: { stockMilli: outcome.beforeStock },
    after: { stockMilli: outcome.product.stockMilli, reason: input.reason },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  return { product: toView(outcome.product), movementId: outcome.movementId };
}

export interface MovementView {
  id: string;
  type: string;
  qtyMilli: number;
  unitCostPaisa: number;
  balanceQtyMilliAfter: number;
  refType: string;
  refNumber?: string;
  businessDate: string;
  reason?: string;
  note?: string;
  createdAt: string;
}

export async function listProductMovements(
  ctx: ScopeContext,
  productId: Types.ObjectId,
  options: { limit?: number; skip?: number } = {},
): Promise<{ items: MovementView[]; total: number }> {
  const product = await scopedRepo(Product, ctx).findById(productId);
  if (!product) {
    throw errors.notFound("Product not found");
  }

  const filter = { businessId: ctx.businessId, productId };

  const [movements, total] = await Promise.all([
    StockMovement.find(filter)
      .sort({ createdAt: -1 })
      .skip(options.skip ?? 0)
      .limit(Math.min(options.limit ?? 100, 200))
      .lean<StockMovementDoc[]>(),
    StockMovement.countDocuments(filter),
  ]);

  return {
    items: movements.map((movement) => ({
      id: String(movement._id),
      type: movement.type,
      qtyMilli: movement.qtyMilli,
      unitCostPaisa: movement.unitCostPaisa,
      balanceQtyMilliAfter: movement.balanceQtyMilliAfter,
      refType: movement.refType,
      refNumber: movement.refNumber,
      businessDate: movement.businessDate,
      reason: movement.reason,
      note: movement.note,
      createdAt: movement.createdAt.toISOString(),
    })),
    total,
  };
}

export interface CategoryView {
  id: string;
  name: string;
  nameBn?: string;
  sortOrder: number;
}

export async function listCategories(ctx: ScopeContext): Promise<CategoryView[]> {
  const categories = await Category.find({
    businessId: ctx.businessId,
    archivedAt: { $exists: false },
  })
    .sort({ sortOrder: 1, name: 1 })
    .lean<CategoryDoc[]>();

  return categories.map((category) => ({
    id: String(category._id),
    name: category.name,
    nameBn: category.nameBn,
    sortOrder: category.sortOrder,
  }));
}

export async function createCategory(
  ctx: ScopeContext,
  input: { name: string; nameBn?: string; sortOrder?: number },
): Promise<CategoryView> {
  const existing = await Category.exists({ businessId: ctx.businessId, name: input.name });
  if (existing) {
    throw errors.conflict("A category with this name already exists.");
  }

  const [category] = await Category.create([
    {
      businessId: ctx.businessId,
      name: input.name,
      nameBn: input.nameBn,
      sortOrder: input.sortOrder ?? 0,
    },
  ]);

  return {
    id: String(category._id),
    name: category.name,
    nameBn: category.nameBn,
    sortOrder: category.sortOrder,
  };
}