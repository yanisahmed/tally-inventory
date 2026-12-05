import { dbConnect } from "@/server/db/mongoose";
import { listProductMovements } from "@/server/modules/inventory/product.service";
import { handler, parseInput } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { requireAuthWithBusiness } from "@/server/shared/http/withAuth";
import { zObjectId } from "@/server/shared/ids";

/**
 * GET /api/products/:id/movements — the stock timeline for one product.
 *
 * Newest first, so the most recent movement is what a shop owner sees when
 * they open the product to check "why is my stock this number?".
 */

type RouteContext = { params: Promise<{ id: string }> };

export const GET = handler<[RouteContext]>(
  async (ctx, { params }) => {
    const { id } = await params;
    const productId = parseInput(id, zObjectId);

    const limit = Number(ctx.request.nextUrl.searchParams.get("limit") ?? "100");
    const skip = Number(ctx.request.nextUrl.searchParams.get("skip") ?? "0");

    await dbConnect();
    const auth = await requireAuthWithBusiness();

    const result = await listProductMovements(
      { businessId: auth.business.businessId, userId: auth.userId },
      productId,
      {
        limit: Number.isFinite(limit) ? limit : 100,
        skip: Number.isFinite(skip) ? skip : 0,
      },
    );

    return ok(result.items, { total: result.total });
  },
  { requireJson: false },
);