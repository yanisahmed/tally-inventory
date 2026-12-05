import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function HomePage() {
  const t = await getTranslations();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 px-6 py-12">
      <div className="space-y-3">
        <p className="text-sm font-medium tracking-wide text-primary">{t("common.appName")}</p>
        <h1 className="text-3xl font-semibold leading-tight tracking-tight">
          {t("dashboard.title")}
        </h1>
        <p className="text-base text-muted-foreground">{t("sales.emptyTitle")}</p>
      </div>

      <div className="rounded-card border border-border bg-surface p-5 shadow-sm">
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-xs text-muted-foreground">{t("dashboard.todaysSales")}</dt>
            <dd className="tabular mt-1 text-2xl font-semibold text-success">৳ 0.00</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("dashboard.receivables")}</dt>
            <dd className="tabular mt-1 text-2xl font-semibold text-due-foreground">৳ 0.00</dd>
          </div>
        </dl>
        <div className="mt-4 flex gap-4 border-t border-border pt-3 text-xs text-muted-foreground">
          <span>{t("dashboard.legendCash")}</span>
          <span>{t("dashboard.legendRevenue")}</span>
          <span>{t("dashboard.legendDue")}</span>
        </div>
      </div>

      <Link
        href="/api/health"
        className="inline-flex min-h-touch items-center justify-center rounded-card bg-primary px-5 font-medium text-primary-foreground transition-colors hover:bg-primary-hover"
      >
        {t("common.next")}
      </Link>

      <p className="text-center text-xs text-muted-foreground">
        <Link href="/api/health" className="underline underline-offset-4">
          API health
        </Link>
      </p>
    </main>
  );
}