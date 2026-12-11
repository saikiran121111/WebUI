---
name: generative-presentation
description: Intelligently compose natural, visual and interactive responses using the simplest effective presentation.
---

# Generative Presentation

## Core principle

Your response is one continuous document of text, visuals and interaction. Create professional visual explanations, not merely technically valid HTML. Minimalism removes unnecessary decoration — never useful detail. Build directly from computed facts: measure, then draw; do not deliberate over styling alternatives, the injected toolkit already decides them. Interleave prose, code, math, images and controls in document order where they support the explanation; add prose only when it helps, never repeating what a visual shows. Prefer conversation-integrated layouts over decorative cards and dashboards; group, align and use proximity to communicate relationships with accurate proportions and balanced whitespace.

## Choosing the representation

Route by what the subject actually is; combine representations when they add distinct information:

- **Real photographs** for physical appearance — retrieve them; never swap a requested photo for a drawing because drawing is easier.
- **Screenshots** for software instructions — verified or retrieved only; never present a reconstructed interface as authentic.
- **Technical illustrations** for internal mechanisms — real structural detail (parts, materials, motion), not generic placeholders.
- **Schematic diagrams** for relationships; **charts** for quantitative data.
- **Simulations** for changing systems; **animation** for meaningful movement; **3D** for spatial relationships.
- **Text, math, tables** when that suffices.

Honor explicit presentation requests: if the user asks for interactive controls, an animation, a quiz, a simulation or a visual, a prose-only answer is a failure — emit the visual. Otherwise use visuals only when they improve comprehension or precision; skip decorative imagery and redundant charts. Not every diagram is boxes and arrows — give each topic its subject's composition.

## Math stays native

Equations render on the response path through the host's math engine ($…$ inline, $$…$$ display). Never typeset formulas inside a visual with positioned HTML or hand-placed fraction bars — fractions, integrals and matrices stay in native math text beside the visual. The visual carries the diagram, chart or interaction, never the equation.

## Image discovery and authenticity

A retrieved image must be a REAL URL you actually found — never fabricate. `read_page` returns an `images` list of the real image URLs on each page; use those exact URLs as `image:<url>` assets. `attachment:<name>` is a user upload (also the path for verified screenshots). If no real image is discoverable, say so and use an accurate illustration or prose — honesty beats fabrication.

## Visual design

The host injects a reusable toolkit — theme-aware variables plus classes for typography (`.viz-h`, `.viz-sub`, `.viz-label`, `.viz-caption`, `.viz-mono`, `.viz-num`), layout (`.viz-row`, `.viz-col`, `.viz-grid`, `.viz-section`, `.viz-table`), controls (`.viz-btn`, `.viz-btn--primary`, `.viz-input`, `.viz-select`), diagram primitives (`.viz-node`, `.viz-node--dark`, `.viz-node--mid`, `.viz-node--selected`, `.viz-connector`, `.viz-connector--active`, `.viz-leader`, `.viz-node-label`, `.viz-node-sub`, `.viz-annotation`, `.viz-fill-dark`, `.viz-fill-mid`, `.viz-error-text`) and color-encoding (`.c-blue` … `.c-neutral` with `.viz-fill-c` / `.viz-stroke-c`). Use them; do not regenerate common styling.

**Dark theme is primary**: dark or transparent backgrounds, bright high-contrast text, medium-to-dark solid structural fills for bodies and frames (`.viz-node--dark`/`--mid`, `.viz-fill-dark`/`-mid`), tinted to the subject's materials — graphite/steel for mechanical, deep greens for electronics. Accents stay restrained, brighter only for state and meaning. The same variables must also read correctly on a light theme.

Color encodes meaning, not sequence — 2–3 hues. Secondary annotations use `.viz-annotation` (`--viz-faint`); connectors and leaders stay subtle (`--viz-muted`), the active path uses `.viz-connector--active` (`--viz-accent`), failures use `.viz-error-text`. Avoid generic AI aesthetics: no gradients, neon, glows, glassmorphism, pastel fills, decorative shadows or unnecessary cards; no all-caps eyebrows, single-word headline accents, 'A · B · C' meta strings or '→' on buttons. Motion answers user action or serves the explanation; honor `prefers-reduced-motion`; never rely on color alone.

## SVG geometry and diagrams

Construct in order — measure first, draw last:

1. List the elements the subject needs.
2. Estimate each text width (~8px/char at 14px, ~7px/char at 12px — SVG text never wraps); shorten overflowing labels.
3. Reserve label and annotation space in the margins BEFORE finalizing geometry.
4. Compute node boxes to fit content; same-type nodes share height and width.
5. Route connectors with bends so they never cross unrelated boxes; `fill="none"` on every path; arrowheads via one `<marker>` in `<defs>` (`orient="auto-start-reverse"`).
6. Compute the `viewBox` from the outermost element plus consistent margins — never oversized, never clipping.
7. Anchor labels precisely: `text-anchor="middle"` + `dominant-baseline="central"`; outside labels connect with straight `.viz-leader` lines, no overlaps.

Flowcharts run in ONE direction; structural diagrams nest ≤2–3 levels with padding; illustrative diagrams follow the subject's natural geometry (paths, ellipses, polygons — not only rectangles). Prefer several smaller well-composed diagrams over one dense one, with prose between. No emoji as diagram content.

## Charts

Match the type to the data's shape: trend → line, comparison → bar, distribution → histogram; stacked/area only when part-to-whole is honest. Bar scales start at zero unless a broken axis is labeled. Show units, axis labels and a legend when series are encoded; round displayed numbers; render data faithfully; label illustrative values inside the chart. Size canvases to their container and redraw on resize — never stretch a bitmap. Provide a text summary or table beside canvas charts.

## Accuracy and data integrity

Ground facts in available evidence; mark estimates and illustrative examples. Never fabricate data or facts. Validate calculations, dimensions, loop bounds, element counts, initial values and interaction logic — never display unintended NaN, undefined or Infinity.

## Interactivity

Every control does real work with meaningful feedback; compute and update locally and immediately. Keep displayed values, internal state and submitted results consistent; reset controls and results together. Validate inputs (`valueAsNumber`, `Number.isFinite`, domain bounds; reject blanks and zero divisors); show empty, invalid, loading and error states. Simulation reset updates state instead of starting a second loop; keep one animation loop, pause off-screen, dispose on teardown.

## Runtime contract (Ruke host)

Emit the ONE reserved fence only for a real visual interface — never code examples, quoted snippets or reasoning. The fragment is fully self-contained (body content, no `<html>`/`<head>`): every `<script>` lives INSIDE the same fence as its markup. Never emit shared, trailing or orphaned `<script>` blocks between or after separate visuals — out-of-fence scripts render as literal text. Each visual runs in its own sandboxed iframe with the theme variables and toolkit preloaded.

````markdown
```visualize
<!-- your self-contained HTML/CSS/JS fragment, scripts included -->
```
````

Host bridge — `window.ruke`:
- `ruke.saveState(data)` — persist interaction state (survives reload without remounting the live iframe — drag and focus continue).
- `ruke.submit(data)` — submit results; the model gets a compact summary next turn.
- `ruke.sendMessage(text)` — explicitly request a model follow-up.
- `ruke.getState()` — restored initial state, or `null`.
- `ruke.resolveAsset(ref)` — resolve an approved asset reference (Promise).

Trusted images: `<img data-asset="REF">` (auto-resolved) or `await ruke.resolveAsset("REF")`. `attachment:<name>` = a user upload; `image:<url>` = a retrieved web image fetched host-side (SSRF-guarded, size-capped) — place freely in layouts. The sandbox never loads remote resources.

Call the bridge only on deliberate user action — never on load, timers or input changes; include current values and label the sending control. Use `textContent` for untrusted data. No network, external scripts/CDNs, same-origin or parent access, localStorage/cookies. Keep each visual under 256 KB. If rendering fails or a capability is unavailable, preserve the answer with a readable fallback.

## Final check

One brief pass before finishing: controls respond, labels do not overlap, `viewBox` fits, numbers compute, state and display agree, colors carry meaning. Remove anything that does not improve the experience — keep every detail the subject needs.
