import { cn } from "../../lib/utils";

/**
 * Centralized "(ph)" marker for V7 surfaces Ruke does not implement yet.
 *
 * The user will implement these features later and remove the markers
 * individually — the full inventory lives in UI_PLACEHOLDERS.md. Styling is
 * quiet and theme-aware (styles/tokens.css `.ph`): no background, border, or
 * warning colors, so placeholders never compete with real UI.
 */
export default function Placeholder({ className }: { className?: string }) {
  return (
    <span
      className={cn("ph", className)}
      title="Not implemented yet."
      aria-label="Not implemented yet."
    >
      (ph)
    </span>
  );
}