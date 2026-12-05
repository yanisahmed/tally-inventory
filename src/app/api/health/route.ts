import mongoose from "mongoose";

import { dbConnect } from "@/server/db/mongoose";
import { handler } from "@/server/shared/http/handler";
import { ok } from "@/server/shared/http/respond";
import { logger } from "@/server/shared/logger";

export const GET = handler(
  async () => {
    const checks: Record<string, { ok: boolean; detail?: string }> = {};

    try {
      await dbConnect();
      const admin = mongoose.connection.db?.admin();

      if (!admin) {
        checks.mongo = { ok: false, detail: "no database handle" };
      } else {
        const pong = (await admin.command({ ping: 1 })) as { ok?: number };
        const hello = (await admin.command({ hello: 1 })) as { setName?: string; msg?: string };

        checks.mongo = {
          ok: pong.ok === 1,
          detail: hello.setName
            ? `replicaSet=${hello.setName}`
            : hello.msg === "isdbgrid"
              ? "sharded"
              : "standalone (transactions unavailable)",
        };

        // A financial app without transactions is a broken app. Report it as
        // unhealthy so a deploy never goes live silently degraded.
        if (!hello.setName && hello.msg !== "isdbgrid") {
          checks.transactions = {
            ok: false,
            detail: "database is standalone; postings cannot be atomic",
          };
        } else {
          checks.transactions = { ok: true };
        }
      }
    } catch (error) {
      logger.error("health.db_check_failed", { error });
      checks.mongo = { ok: false, detail: "connection failed" };
    }

    const healthy = Object.values(checks).every((check) => check.ok);

    if (!healthy) {
      return Response.json(
        { data: { status: "degraded", checks }, error: { code: "INTERNAL" } },
        { status: 503 },
      );
    }

    return ok({ status: "ok", checks, uptimeSeconds: Math.round(process.uptime()) });
  },
  { requireJson: false },
);