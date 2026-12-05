"use client";

import type { ButtonHTMLAttributes } from "react";

/** Primary action button with a loading state that blocks double submits. */
export function SubmitButton({
  children,
  pending,
  pendingLabel,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  pending?: boolean;
  pendingLabel?: string;
}) {
  return (
    <button
      type="submit"
      disabled={pending || rest.disabled}
      aria-busy={pending || undefined}
      className={[
        "inline-flex min-h-touch w-full items-center justify-center rounded-card bg-primary px-5",
        "font-medium text-primary-foreground transition-colors",
        "hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {pending ? (pendingLabel ?? children) : children}
    </button>
  );
}