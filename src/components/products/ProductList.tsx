"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { apiRequest } from "@/lib/api-client";
import { formatTaka } from "@/server/shared/money";
import { formatQuantity } from "@/server/shared/quantities";

/**
 * Products list (T-021).
 *
 * Search, status filter, low-stock filter and pagination all round-trip to the
 * API rather than filtering in memory: a shop can have thousands of products,
 * and only the current page should cross the wire. The response shape mirrors
 * `/api/products`.
 */

export interface ProductListItem {
  id: string;
  name: string;
  nameBn?: string;
  sku: string;
  unit: string;
  sellingPricePaisa: number;
  stockMilli: number;
  stockValuePaisa: number;
  lowStockThresholdMilli: number;
  isLowStock: boolean;
  status: "active" | "archived";
}

type StatusFilter = "active" | "archived" | "all";

export function ProductList({
  initial,
  initialTotal,
  initialTotalPages,
}: {
  initial: ProductListItem[];
  initialTotal: number;
  initialTotalPages: number;
}) {
  const t = useTranslations("products");
  const locale = useLocale() as "bn" | "en";

  const [items, setItems] = useState<ProductListItem[]>(initial);
  const [total, setTotal] = useState(initialTotal);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [lowStock, setLowStock] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (options: { q: string; status: StatusFilter; lowStock: boolean; page: number }) => {
      setLoading(true);
      const params = new URLSearchParams({
        status: options.status,
        page: String(options.page),
        pageSize: "20",
      });
      if (options.q) params.set("q", options.q);
      if (options.lowStock) params.set("lowStock", "true");

      const result = await apiRequest<ProductListItem[]>(`/api/products?${params.toString()}`);
      setLoading(false);

      if (result.ok) {
        setItems(result.data);
        // Pagination meta travels alongside the page, not inside it.
        setTotal(Number(result.meta?.total ?? result.data.length));
        setTotalPages(Number(result.meta?.totalPages ?? 1));
      }
    },
    [],
  );

  // Debounced search. Clearing the box must also clear the filter, so an
  // empty query re-fetches the unfiltered page rather than leaving the last
  // search's results on screen.
  const isFirstRun = useRef(true);
  useEffect(() => {
    // The server already rendered page 1, so the mount pass is skipped — an
    // immediate refetch would flash a loading state for data we already have.
    if (isFirstRun.current) {
      isFirstRun.current = false;
      return;
    }
    const handle = setTimeout(() => {
      setPage(1);
      void load({ q: query, status, lowStock, page: 1 });
    }, query === "" ? 0 : 300);
    return () => clearTimeout(handle);
  }, [query, status, lowStock, load]);

  function applyStatus(next: StatusFilter) {
    setStatus(next);
    setPage(1);
    void load({ q: query, status: next, lowStock, page: 1 });
  }

  function toggleLowStock() {
    const next = !lowStock;
    setLowStock(next);
    setPage(1);
    void load({ q: query, status, lowStock: next, page: 1 });
  }

  function goToPage(next: number) {
    setPage(next);
    void load({ q: query, status, lowStock, page: next });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <input
          type="search"
          inputMode="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          className="min-h-touch w-full rounded-card border border-border-strong bg-surface px-3.5 text-base placeholder:text-muted-foreground/70 focus:outline-none focus-visible:outline-2 focus-visible:outline-primary"
        />
        <a
          href="/api/products/export"
          download
          className="inline-flex min-h-touch shrink-0 items-center rounded-card border border-border bg-surface px-3 text-sm font-medium text-primary"
        >
          {t("export")}
        </a>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(["active", "archived", "all"] as const).map((candidate) => (
          <button
            key={candidate}
            type="button"
            onClick={() => applyStatus(candidate)}
            aria-pressed={status === candidate}
            className={[
              "rounded-full border px-3 py-1",
              status === candidate
                ? "border-primary bg-primary-soft font-medium text-primary"
                : "border-border text-muted-foreground",
            ].join(" ")}
          >
            {candidate === "active"
              ? t("filterActive")
              : candidate === "archived"
                ? t("filterArchived")
                : t("filterAll")}
          </button>
        ))}
        <button
          type="button"
          onClick={toggleLowStock}
          aria-pressed={lowStock}
          className={[
            "rounded-full border px-3 py-1",
            lowStock
              ? "border-due bg-due-soft font-medium text-due-foreground"
              : "border-border text-muted-foreground",
          ].join(" ")}
        >
          {t("filterLowStock")}
        </button>
      </div>

      {loading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("title")}…</p>
      ) : items.length === 0 ? (
        <div className="rounded-card border border-dashed border-border px-4 py-10 text-center">
          <p className="text-base font-medium">
            {query ? t("noResults") : t("emptyTitle")}
          </p>
          {!query ? (
            <Link
              href="/products/new"
              className="mt-3 inline-flex min-h-touch items-center rounded-card bg-primary px-5 font-medium text-primary-foreground"
            >
              {t("emptyAction")}
            </Link>
          ) : null}
        </div>
      ) : (
        <ul className="flex flex-col gap-2" aria-busy={loading}>
          {items.map((product) => (
            <li key={product.id}>
              <Link
                href={`/products/${product.id}`}
                className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-3.5 shadow-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {locale === "bn" && product.nameBn ? product.nameBn : product.name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{product.sku}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="tabular text-sm font-medium">
                    {formatTaka(product.sellingPricePaisa, { locale })}
                  </p>
                  <p
                    className={[
                      "tabular text-xs",
                      product.status === "archived"
                        ? "text-muted-foreground"
                        : product.stockMilli <= 0
                          ? "text-danger-foreground"
                          : product.isLowStock
                            ? "text-due-foreground"
                            : "text-muted-foreground",
                    ].join(" ")}
                  >
                    {product.stockMilli <= 0
                      ? t("outOfStock")
                      : `${formatQuantity(product.stockMilli, locale)} ${product.unit}`}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-between pt-1 text-sm">
          <button
            type="button"
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            className="min-h-touch rounded-card border border-border px-4 disabled:opacity-40"
          >
            ‹
          </button>
          <span className="text-muted-foreground">
            {page} / {totalPages} · {t("unitCount", { count: total })}
          </span>
          <button
            type="button"
            onClick={() => goToPage(page + 1)}
            disabled={page >= totalPages}
            className="min-h-touch rounded-card border border-border px-4 disabled:opacity-40"
          >
            ›
          </button>
        </div>
      ) : null}
    </div>
  );
}