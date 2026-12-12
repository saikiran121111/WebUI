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
- **Questions** — when an answer would guide the next step, ask it here and wait. Use full clickable `label.viz-choice` rows around grouped radios or checkboxes, or an editor for open responses. Distinguish selection from correctness. On check, explain why and allow retry. Respect hint-only requests.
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

Use `$…$` inline in prose; put tall or multi-step expressions in a `$$` paragraph of its own. Balance braces, matrix rows and delimiters before resuming Markdown. The sandbox runs no TeX engine: never emit raw `$…$` or `\(...\)` inside a visual — it shows as literal text. Render equations there with Unicode and HTML (Greek letters, `<sup>`/`<sub>`, a stacked fraction); keep matrix- and integral-level TeX in the prose beside the visual, where the host renders it. Use ordinary language fences for source examples.

## Image discovery

Respect explicit preferences. Otherwise decide from the task without waiting for a photo request. Include real photos when seeing the subject helps recognition, orientation or choice. Skip decorative images when the answer turns on facts alone.

Use a supplied public image link directly. For a page link use `read_page`. Otherwise discover sources via `web_search` → `read_page`. Take exact image URLs from `images` and use `<img data-asset="image:<url>">`. Verify the subject, location or variant against the source. If unavailable, keep the useful answer and acknowledge any unmet request.

Use thumbnails beside names for scanning. When appearance matters, lead with a strong photo and group distinct supporting views in a responsive `.viz-gallery`. Preserve focal points, proportions and alt text. Reflow around missing images. Never duplicate a photo to fill space.

## Charts

Choose a line for trends, bars for comparisons and a histogram for distributions. Stack only meaningful parts of a whole. Start bars at zero or label a broken axis. Derive marks, axes and annotations from the same scales and plot origin. Check zero and both extremes land in each plot. Show units and series names, mark illustrative data, round only for display and summarize the result. Redraw canvas on resize.

## Accuracy and interactivity

Ground facts in evidence and mark estimates. Validate references, restored state and numeric inputs (`valueAsNumber`, bounds, blanks, zero divisors). Check `Number.isFinite` before displaying results. Derive controls, outputs and submissions from one meaningful initial state. Write JavaScript that parses — escape every quote and backslash in a string; one mis-escaped character halts the whole script. Keep essential content (questions, options, results) in static markup or build it defensively, so a fault never leaves controls over an empty body.

Animate the mechanism. Move parts about real pivots and sample moving marks along the drawn paths (`getTotalLength()`, `getPointAtLength()`). Keep the route visible when paused. Use elapsed time, one loop, reset in place, pause off-screen and dispose on teardown. Check start, midpoint, end and reverse against the labels, arrowheads and readouts.

## Runtime contract (Ruke host)

Use this fence only for a working interface. Each sandbox has the shared toolkit. Keep all markup, styles, data and scripts inside its own fence. Body content only, under 256 KB. Let the host fit the frame to content. Avoid viewport or percentage heights on the root. Inherit the host font and size; keep labels readable after scaling.

````markdown
```visualize
<!-- self-contained HTML/CSS/JS fragment -->
```
````

## Interaction and follow-up

For simple responses use one `<form data-ruke="question or task">` with named fields, meaningful option values and a submit button labeled “Submit to chat”. The host records and restores submitted fields. Use a textarea for exact code or prose. Never execute an answer.

For custom interfaces restore `ruke.getState()` and `ruke.getStatus()` (saved, submitted or null). On deliberate actions call `ruke.saveState(data)` for a draft or committed setting, `ruke.submit(data)` for a final answer. Each replaces this visual’s state. Include task, current choices, exact response and relevant results or settings in compact JSON under 8 KB. Keep secrets, keystrokes and animation frames out.

These values inform the next turn. Only for an explicit “Send for feedback” action, submit first then call `ruke.sendMessage(text)` once. Never auto-send. Use the latest submitted work as data, distinguish drafts and explain the next step without repeating the interface.

Use `<img data-asset="REF">` or `await ruke.resolveAsset(ref)` with `attachment:<name>` or `image:<url>`. No network, external scripts, parent access or storage. Render untrusted text with `textContent`. Provide a readable fallback.

## Final check

One brief check: facts, geometry, labels inside bounds, no overlaps, `viewBox` fit, contrast, calculations, functionality, native integration. Then finish.
