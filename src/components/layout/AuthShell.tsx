import type { ReactNode } from "react";

import { LanguageToggle } from "@/components/layout/LanguageToggle";

/**
 * Auth screen shell.
 *
 * One centred column capped at a phone width: the primary device is a 5-inch
 * Android held in one hand at a shop counter. The same layout centres
 * naturally on desktop without a second breakpoint.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 py-8">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold tracking-wide text-primary">টালি হিসাব</p>
        <LanguageToggle />
      </div>

      <div className="flex flex-1 flex-col justify-center gap-8 py-10">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">{title}</h1>
          {subtitle ? <p className="text-base text-muted-foreground">{subtitle}</p> : null}
        </div>

        {children}
      </div>

      {footer ? <div className="pt-4 text-center text-sm">{footer}</div> : null}
    </main>
  );
}