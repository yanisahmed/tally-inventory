"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

/**
 * Bottom navigation for the signed-in app.
 *
 * A fixed bar at the bottom, within thumb reach on the low-end Android phones
 * this targets. Only destinations that exist are listed; later phases add
 * their tabs here so the bar never links to a 404.
 */

const TABS = [
  { href: "/dashboard", key: "dashboard", icon: "🏠" },
  { href: "/products", key: "products", icon: "📦" },
] as const;

export function AppNav() {
  const t = useTranslations("nav");
  const pathname = usePathname();

  return (
    <nav
      aria-label={t("dashboard")}
      className="sticky bottom-0 z-10 border-t border-border bg-surface/95 backdrop-blur"
    >
      <ul className="mx-auto flex w-full max-w-md items-stretch">
        {TABS.map((tab) => {
          const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <li key={tab.href} className="flex-1">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={[
                  "flex min-h-touch flex-col items-center justify-center gap-0.5 py-2 text-[11px]",
                  active ? "font-semibold text-primary" : "text-muted-foreground",
                ].join(" ")}
              >
                <span aria-hidden className="text-lg leading-none">
                  {tab.icon}
                </span>
                {t(tab.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}