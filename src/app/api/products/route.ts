import { dbConnect } from "@/server/db/mongoose";
import { createProduct, listProducts } from "@/server/modules/inventory/product.service";
import {
  createProductSchema,
  productListQuerySchema,
} from "@/server/modules/inventory/product.schemas";
import { handler, parseInput, parseJson } from "@/server/shared/http/handler";
import { created, ok } from "@/server/shared/http/respond";
import { requireAuthWithBusiness } from "@/server/shared/http/withAuth";
import { businessToday } from "@/server/shared/businessDate";

/**
 * GET /api/products — list, search, filter and paginate.
 * POST /api/products — create a product, optionally with opening stock.
 *
 * The business comes from the session; there is no business id in the URL or
 * body for a caller to tamper with.
 */
export const GET = handler(
  async (ctx) => {
    const query = parseInput(
      Object.fromEntries(ctx.request.nextUrl.searchParams),
      productListQuerySchema,
    );

    await dbConnect();
    const auth = await requireAuthWithBusiness();

    const scope = { businessId: auth.business.businessId, userId: auth.userId };
    const result = await listProducts(scope, query);

    return ok(result.items, {
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
    });
  },
  { requireJson: false },
);

export const POST = handler(async (ctx) => {
  const input = await parseJson(ctx.request, createProductSchema);
  await dbConnect();

  const auth = await requireAuthWithBusiness();
  const scope = { businessId: auth.business.businessId, userId: auth.userId };

  const product = await createProduct(scope, input, {
    businessDate: businessToday(auth.business.business.timezone),
    allowNegativeStock: auth.business.business.allowNegativeStock,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });

  return created(product);
});