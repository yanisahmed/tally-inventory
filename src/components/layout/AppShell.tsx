import type { ReactNode } from "react";

import { AppNav } from "@/components/layout/AppNav";
import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { LogoutButton } from "@/components/layout/LogoutButton";

/**
 * Shell for the signed-in app: a compact header, the page, and the bottom nav.
 *
 * Pages own their own <main> content so a page can choose its own width; the
 * shell only guarantees the header, the nav and the safe vertical padding.
 */
export function AppShell({
  businessName,
  title,
  subtitle,
  actions,
  children,
}: {
  businessName: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col">
      <header className="sticky top-0 z-10 border-b border-border bg-background/95 px-4 py-3 backdrop-blur">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="truncate text-xs font-medium tracking-wide text-primary">
              {businessName}
            </p>
            <h1 className="truncate text-xl font-semibold leading-tight tracking-tight">
              {title}
            </h1>
            {subtitle ? (
              <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <LanguageToggle />
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-4 px-4 py-4">{children}</main>

      <footer className="flex items-center justify-between px-4 pb-2">
        <LogoutButton />
      </footer>

      <AppNav />
    </div>
  );
}