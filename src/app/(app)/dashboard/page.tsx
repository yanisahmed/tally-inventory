import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { LogoutButton } from "@/components/layout/LogoutButton";
import { dbConnect } from "@/server/db/mongoose";
import { loadPrimaryBusiness } from "@/server/modules/business/business.service";
import { requireAuth } from "@/server/shared/http/withAuth";
import { businessToday } from "@/server/shared/businessDate";
import { formatTaka } from "@/server/shared/money";

/**
 * Dashboard.
 *
 * Server-rendered and session-guarded on the server, not just in the Proxy: a
 * matcher change must never be able to expose this page. Phase 2 has no
 * financial data yet, so the figures are honest zeros with correct money
 * formatting rather than fake numbers.
 */
export default async function DashboardPage() {
  await dbConnect();

  let auth: Awaited<ReturnType<typeof requireAuth>>;
  try {
    auth = await requireAuth();
  } catch {
    redirect("/login");
  }

  const business = await loadPrimaryBusiness(auth.userId);

  if (!business) {
    redirect("/login");
  }

  const t = await getTranslations();
  const today = businessToday(business.business.timezone);
  const locale = auth.user.locale;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-6 py-8">
      <header className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium tracking-wide text-primary">
            {business.business.name}
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight">
            {t("dashboard.greeting", { name: auth.user.name })}
          </h1>
          <p className="text-xs text-muted-foreground">{today}</p>
        </div>
        <LanguageToggle />
      </header>

      <section className="rounded-card border border-border bg-surface p-5 shadow-sm">
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-xs text-muted-foreground">{t("dashboard.todaysSales")}</dt>
            <dd className="tabular mt-1 text-2xl font-semibold text-success">
              {formatTaka(0, { locale })}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("dashboard.receivables")}</dt>
            <dd className="tabular mt-1 text-2xl font-semibold text-due-foreground">
              {formatTaka(0, { locale })}
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex gap-4 border-t border-border pt-3 text-xs text-muted-foreground">
          <span>{t("dashboard.legendCash")}</span>
          <span>{t("dashboard.legendRevenue")}</span>
          <span>{t("dashboard.legendDue")}</span>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-medium">{t("dashboard.emptyTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("dashboard.setupHint")}</p>
      </section>

      <footer className="mt-auto flex items-center justify-between border-t border-border pt-4">
        <p className="text-xs text-muted-foreground">{auth.user.phone}</p>
        <LogoutButton />
      </footer>
    </main>
  );
}