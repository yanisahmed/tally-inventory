/**
 * Form-level error banner.
 *
 * `role="alert"` so an error is announced immediately after a failed submit —
 * on a counter phone the user is looking at the button, not the field.
 */
export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) {
    return null;
  }

  return (
    <div
      role="alert"
      className="rounded-card border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm text-danger-foreground"
    >
      {message}
    </div>
  );
}