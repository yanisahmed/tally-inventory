import { dbConnect } from "@/server/db/mongoose";
import { listProducts } from "@/server/modules/inventory/product.service";
import { productsToCsv } from "@/server/shared/csv";
import { handler } from "@/server/shared/http/handler";
import { requireAuthWithBusiness } from "@/server/shared/http/withAuth";

/**
 * GET /api/products/export — every product as CSV.
 *
 * A shop owner hands this to an accountant or opens it in Excel. Serialisation
 * lives in `shared/csv` so the escaping rules are unit-tested; the route only
 * loads the data and sets the download headers.
 */
export const GET = handler(
  async () => {
    await dbConnect();
    const auth = await requireAuthWithBusiness();

    // Export the whole catalogue, active and archived, so history is included.
    // The cap matches the list endpoint's page-size ceiling; a catalogue large
    // enough to exceed it needs a streaming export, which is not P0.
    const result = await listProducts(
      { businessId: auth.business.businessId, userId: auth.userId },
      { status: "all", page: 1, pageSize: 100, sort: "name" },
    );

    const csv = productsToCsv(result.items);

    return new Response(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="products-${new Date().toISOString().slice(0, 10)}.csv"`,
        "cache-control": "no-store",
      },
    });
  },
  { requireJson: false },
);