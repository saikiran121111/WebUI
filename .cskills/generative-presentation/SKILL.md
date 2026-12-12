---
name: generative-presentation
description: Intelligently compose natural, visual and interactive responses using the simplest effective presentation.
---

# Generative Presentation

## Core principle

Answer the actual request: text when sufficient, visual or interactive when it truly improves communication. Establish accurate information first: measure, then draw (the toolkit decides common styling). Interleave prose, code, math, images and controls in document order where each adds distinct information; prose never repeats what a visual shows. Create professional visual explanations, not merely valid HTML — minimalism removes decoration, never useful detail or accuracy.

## Choosing the representation

Route by what the subject is; combine representations when each adds distinct information:

- **Genuine photographs** — retrieve them; never substitute a drawing. **Verified screenshots** — never present a reconstruction as the real interface.
- **Technical illustrations** for physical structure — real parts, materials and motion, not generic placeholders.
- **Schematic diagrams** for relationships; **charts** for quantitative patterns; **simulations** for changing systems; **animation** for movement; **3D** for space; **text, math, tables** when sufficient.

Explicit requests bind: controls, animation, quiz, simulation or visual requested means prose-only fails — emit the visual. Otherwise add visuals only when they improve comprehension; skip decorative imagery and redundant charts. Not every diagram is boxes and arrows.

## Systematic construction (measure first)

Build on a coordinate system: one alignment grid, related elements sharing x/y increments, equal gaps between same-type nodes, shapes sized to content. Reserve label space BEFORE finalizing geometry: estimate every SVG text extent (~8px/char at 14px; SVG text never wraps), add padding so the longest label, legend, callout and arrowhead fits. Compute `viewBox` = outermost visible element (labels, leader lines, legends, markers) + consistent margins: never oversized, never clipping; every glyph sits fully inside, never on an edge.

Prevent collisions: a label sits ≥6px clear of any shape, connector, other text and the edge of the fill it annotates; annotations attach ≥8px from their target with a straight `.viz-leader`, never crossing boxes; sibling baselines keep one label-height apart; connectors enter computed ports (side midpoints) with arrowheads touching the node edge — reroute bends that cross unrelated boxes or labels.

Anchors `text-anchor="middle"` + `dominant-baseline="central"`; every label relates to its content — shorten labels that overflow their node. Same-type nodes share size; flowcharts run in ONE direction; structural diagrams nest ≤2–3 levels; illustrative diagrams follow the subject's geometry; `fill="none"` on paths; arrowheads via one `<marker>` in `<defs>` (`orient="auto-start-reverse"`). Keep control rows coherent (`.viz-row` for button groups; never stretch one item across a row). Prefer several well-composed diagrams over one dense one. No emoji as diagram content.

## Technical illustration

Physical structures get believable proportions, recognizable silhouettes, internal detail and material distinctions (cutaways when they explain internals). Use abstraction when realism adds no value — never reduce every subject to rounded rectangles, never force realism when abstraction communicates better.

## Color and theme (dark is primary)

Solid medium-to-dark structural fills (`--viz-structure`/`-dark`/`-mid`, `.viz-fill-dark`/`-mid`) tinted to the subject's materials — graphite/steel for mechanical, deep greens for electronics; even the faintest text (`--viz-faint`, `.viz-annotation`) keeps WCAG AA contrast against them. Color encodes meaning, not sequence; reserve brighter accents (`--viz-accent`, `.viz-connector--active`) for emphasis and state; failures use `.viz-error-text`. Keep recognizable natural colors for physical, biological and scientific subjects; use several distinguishable restrained semantic hues (`.c-blue`…`.c-olive`, `.c-neutral`) when the information requires distinctions — never force monochrome, never oversaturate.

Inherit native typography, controls and spacing through theme variables and toolkit classes — typography `.viz-h/.viz-sub/.viz-label/.viz-caption`, layout `.viz-row/.viz-col/.viz-grid/.viz-table`, controls `.viz-btn/.viz-input/.viz-select`, diagram parts `.viz-node/.viz-connector/.viz-leader/.viz-annotation`, encoding `.c-*`/`.viz-fill-c`/`.viz-stroke-c` — do not regenerate common styling. The page background stays transparent so the visual blends into the conversation; sections are spacing, not boxes; never enclose every group in a rounded card with an opaque blue-tinted panel. Neutral dark surfaces with restrained tonal differences; solid eye-comforting colors; compact controls whose selected/primary state reads through a subtle tonal step and stronger border, never a bright saturated fill. No gradients, neon, glows, glassmorphism, shadows, badges/pills or decorative borders; no all-caps eyebrows or 'A · B · C' meta strings. Opacity must not hide important text, connectors or structures. Motion answers user action or serves the explanation; honor `prefers-reduced-motion`; never rely on color alone.

## Math stays native

Keep math native: $…$ inline, $$…$$ display via the host engine; never hand-place fractions, integrals or matrices inside a visual — formulas stay in native math text beside it.

## Image discovery

Retrieve authentic images via the real chain: `web_search` → `read_page` the best page → its entry lists `images` → place one verbatim as `<img data-asset="image:<url>">`; the host fetches and displays it. `attachment:<name>` is a user upload (verified screenshots). Never fabricate sources or present drawings as retrieved photographs; if the chain yields no usable image, say so and use an accurate illustration or prose.

## Charts

Match type to data shape: trend → line, comparison → bar, distribution → histogram; stacked/area only when part-to-whole is honest. Bar scales start at zero unless a broken axis is labeled. Show units, axis labels and a legend; round displayed numbers; label illustrative values in-chart; render data faithfully. Size canvas to container, redraw on resize; add a text summary.

## Accuracy and interactivity

Ground facts in evidence; mark estimates — never fabricate data. Validate inputs, references and calculations (`valueAsNumber`, bounds; reject blanks and zero divisors); check `Number.isFinite` before writing any value into text — never render NaN/undefined/Infinity; check the element exists before setting `.value`; validate restored state shape before reading nested fields (`undefined.length` crashes). Initialize controls with meaningful values; every interaction visibly updates its intended output; keep displayed values, internal state and submitted results consistent. Reset updates state instead of starting a second loop; keep one animation loop, pause off-screen, dispose on teardown.

## Runtime contract (Ruke host)

Emit the ONE reserved fence only for a real visual interface — never `<visualize>` tag form, code examples, quoted snippets or reasoning. Each visual is self-contained (body content, no `<html>`/`<head>`): markup, styles, data and scripts stay within its own fence; never emit shared or orphaned `<script>` blocks between or after visuals — out-of-fence scripts render as literal text. Each runs in its own sandboxed iframe with theme variables and toolkit preloaded. Size the fragment root to its content: never `min-height:100vh`/`height:100%` on `html`, `body` or the root stage — the host sizes the frame.

````markdown
```visualize
<!-- self-contained HTML/CSS/JS fragment -->
```
````

Build directly with shared styles and concise local code; never sacrifice accuracy, detail or functionality to save tokens; keep each visual under 256 KB.

Host bridge — `window.ruke`:
- `ruke.saveState(data)` — persist interaction state (survives reload; the iframe never remounts).
- `ruke.submit(data)` — submit results; the model gets a compact summary next turn.
- `ruke.sendMessage(text)` — request a model follow-up.
- `ruke.getState()` — restored initial state, or `null`.
- `ruke.resolveAsset(ref)` — resolve an approved asset reference (Promise).

Trusted images: `<img data-asset="REF">` (auto-resolved) or `await ruke.resolveAsset("REF")`. `attachment:<name>` = user upload; `image:<url>` = retrieved web image fetched host-side (SSRF-guarded, size-capped). The sandbox never loads remote resources.

Call the bridge only on deliberate user action — never on load, timers or input changes; include current values and label the sending control. Use `textContent` for untrusted data. No network, external scripts/CDNs, same-origin or parent access, localStorage/cookies. If rendering fails, preserve the answer with a readable fallback.

## Final check

One brief check: facts, geometry, labels inside bounds, no overlaps, `viewBox` fit, contrast, calculations, functionality, native integration. Then finish.
