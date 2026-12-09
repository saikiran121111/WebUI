"use client";
import { useEffect } from "react";
import { applyStoredAppearance, applyShowReasoning, loadShowReasoning } from "../../lib/ui/appearance";

/**
 * Applies the stored V7 appearance (theme/density/width/text-size/outlines/
 * glass + reasoning visibility) to <html> on mount. The root layout carries
 * suppressHydrationWarning, so client-side data-attribute application is
 * hydration-safe; CSS custom properties do the rest. Renders nothing.
 */
export default function AppearanceInit() {
  useEffect(() => {
    applyStoredAppearance();
    applyShowReasoning(loadShowReasoning());
  }, []);
  return null;
}