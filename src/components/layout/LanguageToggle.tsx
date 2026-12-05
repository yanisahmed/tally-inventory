"use client";

import { useLocale } from "next-intl";

import { LOCALES, LOCALE_LABELS, type Locale } from "@/i18n/config";

/**
 * Language switcher.
 *
 * Posts to /api/locale, which sets the cookie and redirects back. A full page
 * load rather than a client state swap is deliberate: the server renders the
 * document's `lang` attribute and the correct font metrics, and Bangla line
 * height differs from Latin — a client-only toggle would leave the layout
 * subtly wrong.
 */
export function LanguageToggle() {
  const locale = useLocale() as Locale;

  return (
    <form
      action="/api/locale"
      method="post"
      className="flex items-center gap-1 rounded-full border border-border bg-surface p-1"
      aria-label="Language"
    >
      {LOCALES.map((candidate) => {
        const active = candidate === locale;
        return (
          <button
            key={candidate}
            type="submit"
            name="locale"
            value={candidate}
            aria-pressed={active}
            className={[
              "rounded-full px-3 py-1 text-xs font-medium transition-colors",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            ].join(" ")}
          >
            {LOCALE_LABELS[candidate]}
          </button>
        );
      })}
    </form>
  );
}