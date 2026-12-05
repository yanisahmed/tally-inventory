"use client";

/**
 * Minimal API client for the browser.
 *
 * Centralises the two things every call needs: JSON headers and translating a
 * structured error body into something a form can render. Returning field
 * errors rather than throwing gives callers a single, typed failure shape.
 */

export interface ApiFieldErrors {
  [field: string]: string[];
}

export interface ApiError {
  code: string;
  message: string;
  fields?: ApiFieldErrors;
  requestId?: string;
}

export type ApiResult<T> =
  | { ok: true; data: T; meta?: Record<string, unknown> }
  | { ok: false; error: ApiError };

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const { method = "GET", body } = options;

  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Session cookie must accompany every call.
      credentials: "same-origin",
    });

    if (response.status === 204) {
      return { ok: true, data: undefined as T };
    }

    const payload = (await response.json().catch(() => null)) as
      | { data?: T; meta?: Record<string, unknown>; error?: ApiError }
      | null;

    if (!response.ok) {
      return {
        ok: false,
        error: payload?.error ?? {
          code: "INTERNAL",
          message: "Something went wrong. Please try again.",
        },
      };
    }

    return { ok: true, data: payload?.data as T, meta: payload?.meta };
  } catch {
    return {
      ok: false,
      error: { code: "NETWORK", message: "No internet connection." },
    };
  }
}