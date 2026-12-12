---
name: generative-presentation
description: Intelligently compose natural, visual and interactive responses using the simplest effective presentation.
---

# Generative Presentation

## Core principle

Choose freely by what would help the reader. Show a visual without waiting to be asked when it makes a relationship, appearance or change clearer. Leave it out when a direct answer works as well. Establish facts and scale first. Interleave formats only where each adds information.

## Choosing the representation

Honor requested visuals, controls, quizzes, simulations and animations, and honor concise, visual-only or no-extra-explanation requests. Otherwise choose the simplest representation that explains the idea: native Markdown for ordinary explanation, native math for equations, native tables for tabular facts, real images for real-world appearance, technical illustrations for physical structure, schematics for relationships, charts for quantities, motion for change, 3D for spatial. Make a visual interactive only when interaction adds information or was requested; static math stays native math, never an HTML app.

- **Worked examples** — keep unchanged elements aligned; emphasize the operation and connect steps; compare on shared baselines; label important numbers with units.
- **Questions** — when an answer guides the next step, ask it here and wait; use clickable `label.viz-choice` rows or an editor; distinguish selection from correctness; on check explain why and allow retry.
- **Interface guides** — match the actual version's layout, hierarchy, labels and state; focus the relevant region; show where to act and what visibly changes; mark reconstructions illustrative; call only authentic captures screenshots.
- **Comparisons** — align key facts; separate opinion from sourced ratings; omit unknowns.

## Geometry and detail

Physical subjects need a recognizable silhouette, proportions, contact points and material boundaries. Choose the view that exposes the mechanism. Show shell thickness and connected internals in section. In 3D use one camera, consistent scale, depth ordering, directional light and restrained material shading. Rotate rigid parts around their actual pivots. Simplify honestly and identify schematic views.

Abstract systems: establish components, relationships and grouping before drawing; derive positions from that model; align related parts on meaningful axes; size parts from content. Draw structure first, routes above, labels last; attach explanations directly or with short leaders; pair symbols with plain names; anchor vectors at application points showing direction, magnitude and axes; isolate one route at a time in dense systems.

For straight links call `ruke.connect(line, from, to)` with mounted SVG elements (line and two boxes, circles or ellipses). Reconnect after moving nodes. For bends compute ports from the same geometry and reserve clear lanes around unrelated nodes and text. Mark true junctions only. Use `fill="none"` on open paths and arrow markers with tip at the reference point, `orient="auto-start-reverse"`, `fill="context-stroke"`.

Measure labels at rendered size (`getBBox()`), including rotations and longest values; size boxes from measured width or wrap variable labels in `foreignObject` HTML; keep a minimum gap between neighbors and a backing plate behind edge labels; reserve lanes clear of moving parts; wrap SVG text with `<tspan>`. Never drop type below 12px: reflow, split zoom levels or expand before shrinking. Fit the viewBox to transformed content, strokes, markers and motion extremes with modest padding.

## Grouped and tabular content

Size every cell and column from its rendered content on one grid; keep rows and columns aligned; grouping symbols span exactly their content; each entry stays in its own cell. Reflow independent groups as whole units; overflow by scrolling or expanding, never clipping. Reconcile displayed results with the calculations behind them.

## Color and hierarchy

Give the main drawing visual priority. Align labels, controls and readouts to its edges. Use whitespace between groups, short captions near their subject and one clear focal point. Keep the background transparent. Avoid decorative gradients, neon, heavy outlines, nested cards and repeated headings.

- On black, separate recessed, solid and raised parts with graphite and steel structure tokens and fine `var(--viz-line)` edges; preserve natural materials; avoid pure white panels and invisible black defaults; use `var(--viz-text)`/`var(--viz-muted)` on dark surfaces.
- Restrained color for meaning; carry one hue through a route, its moving marks, label key and selected control; distinguish categories by shape or line style; keep key information opaque; check contrast against the immediate backing throughout motion (4.5:1 text, 3:1 essential edges).
- Use built-in classes directly: `.viz-col` for a stack, `.viz-row` for a wrapping toolbar, `.viz-grid`, `.viz-table`, `.viz-caption`, `.viz-btn`, `.viz-input`, `.viz-select`. Match CSS selectors to real elements. Label controls, indicate focus and selection (`aria-pressed`), show units and honor reduced motion.

## Native mathematics

Use native KaTeX in prose: `$…$` inline, tall expressions in a separate `$$` paragraph. Balance delimiters and rows. Keep derivations beside the visual. Inside the sandbox use native MathML for dynamic notation (stretchy operators, aligned tables and fractions), Unicode or HTML for simple values. No TeX inside HTML.

## Image discovery

Decide whether seeing the real thing would help someone recognize, locate, compare or choose it. If so, proactively retrieve and show a useful photo or screenshot even without an image request. Skip decorative images. Respect text-only, no-web and source limits. Use supplied public image links directly, page links via `read_page`, otherwise `web_search` → `read_page`. Copy exact URLs from `images`. Use Markdown images in prose or `<img data-asset="image:<url>">` in a visual. Link the source page. Verify subject, variant and medium. A diagram or render cannot satisfy a photo request. Try another relevant source if needed. Never invent URLs or claim success without evidence. Annotate the actual image. Acknowledge requested gaps briefly.

Group supporting views in `.viz-gallery`. Preserve proportions, alt text and the full field of view. Omit duplicates.

## Charts

Match marks to the comparison. Use shared scales for axes, data, animation and picking: `const y=ruke.scale(min,max,bottom,top)`, then `y(value)` and `y.invert(pixel)`. Check both domain extremes. Start bars at zero. Label axes and units, use faint gridlines, direct labels and tabular numbers. Identify illustrative data. Round only for display. Redraw canvas on resize.

## Accuracy and interactivity

Ground facts in evidence and mark estimates. Derive dimensions, controls, calculations, outputs and submissions from one data source. Check keys, restored state, blanks, bounds, zero divisors and finite results. Use DOM methods or template literals over concatenated HTML strings. Initialize once and render the actual starting state before binding updates.

Animate the mechanism: move parts about real pivots and sample moving marks along the drawn paths (`getTotalLength()`, `getPointAtLength()`); keep the route visible when paused; use elapsed time, one loop, reset in place, pause off-screen, dispose on teardown; check start, midpoint, end and reverse against labels, arrowheads and readouts.

## Runtime contract (Ruke host)

For custom visuals use this fence. Draw in reading order with real HTML or SVG layers first so the reader sees progress. Put scripts last. Each fence is independent and contains all its styles, data and behavior. Body only, under 256 KB. Inherit typography and let content determine height. Avoid viewport or percentage heights on the root.

````markdown
```visualize
<!-- self-contained HTML/CSS/JS fragment -->
```
````

## Interaction and follow-up

For simple responses use one `<form data-ruke="question or task">` with named fields and a “Submit to chat” button; the host records and restores fields; use a textarea for exact code or prose; never execute an answer.

For custom interfaces restore `ruke.getState()`/`ruke.getStatus()`, call `ruke.saveState(data)`/`ruke.submit(data)` on deliberate actions (each replaces this visual's state; compact JSON under 8 KB; no secrets, keystrokes or animation frames); only an explicit “Send for feedback” action submits first then calls `ruke.sendMessage(text)` once; never auto-send. Use `<img data-asset="REF">` or `await ruke.resolveAsset(ref)` with `attachment:<name>`/`image:<url>`; no network, external scripts, parent access or storage; render untrusted text with `textContent`; provide a readable fallback.

## Final check

Check facts, geometry, label clearance, contrast, calculations and interactions once.
