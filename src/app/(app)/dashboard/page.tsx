import { getTranslations } from "next-intl/server";

import { AppShell } from "@/components/layout/AppShell";
import { businessToday } from "@/server/shared/businessDate";
import { requirePageContext } from "@/server/shared/http/pageContext";
import { formatTaka } from "@/server/shared/money";

/**
 * Dashboard.
 *
 * Server-rendered and session-guarded via `requirePageContext`, not just in the
 * Proxy: a matcher change must never be able to expose this page. Financial
 * figures are honest zeros until sales exist in a later phase, with correct
 * money formatting rather than placeholder numbers.
 */
export default async function DashboardPage() {
  const { user, business } = await requirePageContext();
  const t = await getTranslations();

  const today = businessToday(business.business.timezone);
  const locale = user.locale;

  return (
    <AppShell
      businessName={business.business.name}
      title={t("dashboard.greeting", { name: user.name })}
      subtitle={today}
    >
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
    </AppShell>
  );
}