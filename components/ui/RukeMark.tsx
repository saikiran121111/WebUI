import { cn } from "../../lib/utils";

/**
 * Ruke official logo glyph (V7 mark — stroke "R" on a 32×32 grid).
 *
 * Deliberately NOT `.ui-icon`: tokens.css thins only icons that carry that
 * class, so the 3px presentation stroke survives here. Sizing is driven by
 * the container's scoped CSS (e.g. `.brand-mark .ruke-logo-svg`,
 * `.home-center-mark .ruke-logo-svg`), matching the V7 prototype.
 */
export default function RukeMark({ className }: { className?: string }) {
  return (
    <svg
      className={cn("ruke-logo-svg", className)}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M8 26V6h10a6 6 0 0 1 0 12H8M16 18l9 8"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={3}
      />
    </svg>
  );
}