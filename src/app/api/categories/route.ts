import { dbConnect } from "@/server/db/mongoose";
import { createCategory, listCategories } from "@/server/modules/inventory/product.service";
import { handler, parseJson } from "@/server/shared/http/handler";
import { created, ok } from "@/server/shared/http/respond";
import { requireAuthWithBusiness } from "@/server/shared/http/withAuth";
import { z } from "zod";

/**
 * GET  /api/categories — list active categories.
 * POST /api/categories — create one.
 */

const createCategorySchema = z.strictObject({
  name: z.string().trim().min(2, "Category name must be at least 2 characters").max(60),
  nameBn: z.string().trim().max(60),
  sortOrder: z.number().int().min(0).max(10_000),
});

export const GET = handler(
  async () => {
    await dbConnect();
    const auth = await requireAuthWithBusiness();

    return ok(
      await listCategories({ businessId: auth.business.businessId, userId: auth.userId }),
    );
  },
  { requireJson: false },
);

export const POST = handler(async (ctx) => {
  const input = await parseJson(ctx.request, createCategorySchema);

  await dbConnect();
  const auth = await requireAuthWithBusiness();

  return created(
    await createCategory(
      { businessId: auth.business.businessId, userId: auth.userId },
      input,
    ),
  );
});