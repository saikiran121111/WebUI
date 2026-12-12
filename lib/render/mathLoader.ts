/**
 * Lazy math bundle loader (F157 reliability law).
 *
 * The KaTeX plugin bundle (`lib/render/math`) is dynamically imported only
 * when a message actually contains TeX delimiters. A chunk load can fail
 * transiently (dev HMR churn, a dropped network hop); a single retry covers
 * that. When the bundle STILL cannot load, the loader resolves `null` instead
 * of throwing, so the renderer can SURFACE the degradation honestly (an
 * inline note) instead of silently falling back to raw `$…$` text — the
 * F156 live run showed a swallowed `.catch(() => {})` leaving literal TeX
 * visible with no explanation.
 *
 * Kept separate from `lib/render/math` itself: importing THAT module is the
 * expensive thing (it pulls `katex/dist/katex.min.css`), so the retry helper
 * must live behind the same dynamic-import boundary.
 */
export async function loadMathBundle(): Promise<unknown | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await import("./math");
    } catch {
      /* failed module requests are not cached by the ESM spec — retry once */
    }
  }
  return null;
}
