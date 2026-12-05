"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";

/**
 * Labelled text input.
 *
 * Errors are wired through `aria-describedby`/`aria-invalid` so the Bangla
 * validation messages are announced by a screen reader, not just coloured red.
 * `inputMode` lets the phone and amount fields open the right keypad on the
 * low-end Android devices this targets.
 */

export interface FormFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  errors?: string[];
  hint?: string;
  trailing?: ReactNode;
}

export function FormField({
  label,
  errors,
  hint,
  trailing,
  id,
  className,
  ...rest
}: FormFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;
  const hasError = (errors?.length ?? 0) > 0;

  return (
    <div className="space-y-1.5">
      <label htmlFor={fieldId} className="block text-sm font-medium text-foreground">
        {label}
      </label>

      <div className="relative">
        <input
          id={fieldId}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? errorId : hint ? hintId : undefined}
          className={[
            "min-h-touch w-full rounded-card border bg-surface px-3.5 text-base",
            "placeholder:text-muted-foreground/70",
            "transition-colors focus:outline-none focus-visible:outline-2",
            hasError
              ? "border-danger focus-visible:outline-danger"
              : "border-border-strong focus-visible:outline-primary",
            trailing ? "pr-12" : "",
            className ?? "",
          ]
            .filter(Boolean)
            .join(" ")}
          {...rest}
        />
        {trailing ? (
          <div className="absolute inset-y-0 right-0 flex items-center pr-1">{trailing}</div>
        ) : null}
      </div>

      {hasError ? (
        <p id={errorId} className="text-sm text-danger-foreground">
          {errors![0]}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}