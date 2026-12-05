import { dbConnect } from "@/server/db/mongoose";
import {
  archiveProduct,
  getProduct,
  updateProduct,
} from "@/server/modules/inventory/product.service";
import { updateProductSchema } from "@/server/modules/inventory/product.schemas";
import { errors } from "@/server/shared/errors";
import { handler, parseInput, parseJson } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { requireAuthWithBusiness } from "@/server/shared/http/withAuth";
import { zObjectId } from "@/server/shared/ids";

/**
 * GET /api/products/:id — one product.
 * PATCH /api/products/:id — edit fields (never stock).
 * DELETE /api/products/:id — archive (soft; history is kept).
 */

type RouteContext = { params: Promise<{ id: string }> };

async function resolve(id: string) {
  const auth = await requireAuthWithBusiness();
  return {
    auth,
    productId: parseInput(id, zObjectId),
    scope: { businessId: auth.business.businessId, userId: auth.userId },
  };
}

export const GET = handler<[RouteContext]>(
  async (_ctx, { params }) => {
    const { id } = await params;

    await dbConnect();
    const { scope, productId } = await resolve(id);

    return ok(await getProduct(scope, productId));
  },
  { requireJson: false },
);

export const PATCH = handler<[RouteContext]>(async (ctx, { params }) => {
  const { id } = await params;
  const input = await parseJson(ctx.request, updateProductSchema);

  await dbConnect();
  const { scope, productId } = await resolve(id);

  return ok(await updateProduct(scope, productId, input));
});

export const DELETE = handler<[RouteContext]>(
  async (ctx, { params }) => {
    const { id } = await params;

    await dbConnect();
    const { scope, productId } = await resolve(id);

    // The service throws its own not-found; this guard is for the impossible
    // case that it returns nothing, so the type stays honest.
    const product = await archiveProduct(scope, productId, {
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });

    if (!product) {
      throw errors.notFound("Product not found");
    }

    return ok(product);
  },
  { requireJson: false },
);