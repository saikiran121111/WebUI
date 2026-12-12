---
name: generative-presentation
description: Intelligently compose natural, visual and interactive responses using the simplest effective presentation.
---

# Generative Presentation

## Core principle

Decide what the reader should understand at a glance. Establish the facts and scale first. Interleave prose, code, math, images and controls where each adds information. Introduce the relationship to look for and explain its consequence using the same names as the visual.

## Choosing the representation

Honor requested visuals, controls, quizzes, simulations and animations. Otherwise choose the simplest representation that explains the idea. Use technical illustrations for structure, schematics for relationships, charts for quantities, motion for change and 3D for spatial reasoning.

- **Worked examples** — keep unchanged elements aligned. Emphasize the operation, connect intermediate steps and make the result clear. Compare alternatives on shared baselines. Give each important number its label and unit. Use subtle dividers or a shared boundary only where grouping helps.
- **Questions** — state the task, offer concise parallel choices as full clickable `label.viz-choice` rows around native grouped radios or checkboxes. Keep selection distinct from correctness. On check, explain the reason beside the answer with words as well as color. Allow a retry. Respect requests to wait or give only a hint.
- **Interface guides** — match the actual version's layout, hierarchy, labels and state. Focus on the relevant region. Show where to act and what visibly changes. Identify a reconstruction as illustrative. Only call an authentic capture a screenshot.
- **Comparisons** — align key facts, separate opinion from sourced ratings and omit unknowns.

## Geometry and detail

Trace the explanation from source through each relevant interface to the outcome. For physical subjects choose a revealing view and establish recognizable proportions. In a cutaway show shell thickness, functional internals, attachment points and material boundaries. Include the details that explain how parts fit or move. Label schematic simplifications. For abstract systems align peers and group by function.

Draw structure first, routes above it, labels last. Attach each explanation to its feature with direct placement or a short unambiguous leader. Pair symbols with plain names and meaning. Anchor vectors at their point of application and show direction, relative magnitude and reference axes where relevant. Keep dense systems legible by isolating one route at a time while retaining context.

Compute endpoints from shared geometry at shape boundaries. Route around unrelated objects and text. Use consistent strokes, `fill="none"` on open paths and visible markers with the tip at the reference point, `orient="auto-start-reverse"` and `fill="context-stroke"`.

Measure labels at rendered size (`getBBox()`), including rotations and longest values. Reserve lanes clear of moving parts. Wrap SVG text with `<tspan>`. Reflow or split crowded views before shrinking type. Fit the viewBox to transformed content, strokes, markers and motion extremes with modest padding.

## Color and hierarchy

Use the host toolkit on a transparent background. Separate sections with space. Skip decorative cards, gradients, neon, glows, glass, shadows, badges and all-caps eyebrows.

- On black, separate recessed, solid and raised parts with graphite and steel tones (`--viz-inset`, `--viz-structure-dark`, `--viz-structure`, `--viz-structure-mid`). Use fine `var(--viz-line)` edges. Preserve natural materials. Avoid pure white panels and invisible black defaults. Use `var(--viz-text)` and `var(--viz-muted)` on dark surfaces. Define extra variables locally.
- Use restrained color for meaning. Carry the same hue through a route, its moving marks, label key and selected control. Distinguish categories by shape or line style too. Pair classes like `.c-teal` with `.viz-fill-c` or `.viz-stroke-c`. Keep key information opaque. Check contrast against the immediate backing throughout motion, 4.5:1 for text and 3:1 for essential edges.
- Use `.viz-h`, `.viz-sub`, `.viz-label`, `.viz-caption` and wrapping `.viz-row`, `.viz-col`, `.viz-grid` or `.viz-table`. Keep native `.viz-btn`, `.viz-input` and `.viz-select` controls compact, labeled and keyboard accessible. Preserve focus indicators, expose toggle state with `aria-pressed` and show range values with units. Honor `prefers-reduced-motion`.

## Native mathematics

Use `$…$` inline. Put tall or multi-step expressions in a separate paragraph with `$$` on its own line above and below the TeX. Balance braces, matrix rows, environments and delimiters before resuming Markdown. Keep formulas outside visuals. Use ordinary language fences for source examples.

## Image discovery

Respect explicit preferences. Otherwise decide from the task without waiting for a photo request. Include real photos when seeing the subject helps recognition, orientation or choice, such as identifying a destination alongside a map, assessing a space or comparing product variants. Skip decorative images when the answer turns on facts alone.

Use a supplied public image link directly. For a page link use `read_page`. Otherwise discover sources via `web_search` → `read_page`. Take exact image URLs from `images` and use `<img data-asset="image:<url>">`. Verify the subject, location or variant against the source. If unavailable, keep the useful answer and acknowledge any unmet request.

Use thumbnails beside names for scanning. When appearance matters, lead with a strong photo and group distinct supporting views in a responsive `.viz-gallery`. Preserve focal points, proportions and alt text. Reflow around missing images. Never duplicate a photo to fill space.

## Charts

Choose a line for trends, bars for comparisons and a histogram for distributions. Stack only meaningful parts of a whole. Start bars at zero or label a broken axis. Derive marks, axes and annotations from the same scales and plot origin. Check where zero and both extremes land in each plot, including during animation. Show units and series names, mark illustrative data, round only for display and summarize the result. Redraw canvas on resize.

## Accuracy and interactivity

Ground facts in evidence and mark estimates. Validate references, restored state and numeric inputs (`valueAsNumber`, bounds, blanks, zero divisors). Check `Number.isFinite` before displaying results. Derive controls, outputs and submissions from one meaningful initial state.

Animate the mechanism. Move parts about real pivots and sample moving marks along the drawn paths (`getTotalLength()`, `getPointAtLength()`). Keep the route visible when paused. Use elapsed time, one loop, reset in place, pause off-screen and dispose on teardown. Check start, midpoint, end and reverse against the labels, arrowheads and readouts.

## Runtime contract (Ruke host)

Emit the ONE reserved fence only for a real visual interface — never `<visualize>` tag form, code examples, quoted snippets or reasoning. Each visual is self-contained (body content, no `<html>`/`<head>`): markup, styles, data and scripts stay within its own fence; never emit shared or orphaned `<script>` blocks between or after visuals. Each runs in its own sandboxed iframe with theme variables and toolkit preloaded. Size the fragment root to its content: never `min-height:100vh`/`height:100%` on `html`, `body` or the root stage — the host sizes the frame.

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
