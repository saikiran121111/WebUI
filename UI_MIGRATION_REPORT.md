# RUKE Final V7 UI Migration — Report

**Date**: 2026-12-09 · **Branch**: `local` · **Rollback point**: `3daa8df` · **Commits**: none (all work uncommitted; NO commits unless asked).
**Visual reference**: `C:\Users\Ruku\Downloads\ruke_ui_refined_v7.html` (untrusted downloaded file — visual reference only, never executed).
**Scope**: pure UI/UX migration of 13 steps. No backend rewrite (one user-requested route change, see §6-I). No restored removed features. No fabricated data/models/stats.

## 1. What shipped (steps 1–13)

| Step | Surface | Result |
|---|---|---|
| 1–4 | Design foundation | `styles/tokens.css` three themes (black/charcoal/beige via `html[data-theme]`, `--theme-*` + legacy aliases), `.ui-icon` stroke law, `.ph`, scrollbars, reduced-motion; `Placeholder.tsx` + `RukeMark.tsx`; `lib/ui/appearance.ts` + `AppearanceInit.tsx` (localStorage `rukeAppearance` / `rukeShowReasoning`); sidebar resize hook (216–420px, collapsed persistence, Ctrl+B, dblclick reset). |
| 5 | Sidebar | `styles/sidebar.css` + `Sidebar.tsx` rewrite: brand row, `#newChatTop`, search, inert nav, recents (all testids), select strip, profile row, `#sidebarResize`, mobile backdrop. |
| 6 | Top bar | `styles/topbar.css` + `TopBar.tsx`: in-flow 56px bar (deviation §4), crumb "Local workspace", expand/mobile/browser/progress/settings controls; inert Back/Forward + History/Plugins pill dropped (verified test-free). |
| 7 | Layout + home | `.app` grid shell; `EmptyState` → V7 true-home (center mark, time-aware greeting, hero composer, meta row). |
| 8 | Composer | `styles/composer.css`; `ChatInput.tsx` restyle; ArrowUp send glyph (deviation); real model-alias plumbing (`TokenMeterSnapshot.modelAlias` from `/api/model-stats`). |
| 9 | Messages | `styles/messages.css`; `ChatMessage.tsx` frame (bubble 17/17/5/17 + `--theme-bubble`, 23px assistant RukeMark, msg-tools, V7 reasoning block on the button mechanism); `markdown.css` prose → V7 reading stack; `code.css` tokens + Shiki light palette under beige. |
| 10 | Settings | `styles/settings.css`; SettingsMenu → V7 centered modal with V7's own class names (tokens.css attribute rules fire); 4 real tabs + REAL Appearance + REAL Profile panels + (ph) Models/Connectors/Mods/Ruke Code + real Shortcuts; CapabilityStatusPanel/EnginesSettings token pass. |
| 11 | Token pass | ProgressChip (+ `styles/progress.css`), ProcessingStatus, SkillsModal, RecentsModal, ConfirmDialog, CompactDividerBadge, retry/save banners, jump-to-latest pill — every white-rgba surface themed. |
| 12 | Validation | typecheck 0 · vitest 2869/2869 (two consecutive clean runs) · build 0 · exclusive Playwright batches (results §5). |
| 13 | Deliverables | this report + `UI_PLACEHOLDERS.md`. |

## 2. Hard laws honoured

- All testids/aria-labels/titles/exact strings survive (see `UI_PLACEHOLDERS.md` §3 and the checkpoint contract list): `send-button`, `token-meter`, `slash-skill-menu`, `effort-toggle`, `attachment-chip`, `chip-phase`, `indexed-badge`, `file-input`, `messages-scroll`, `user-message-bubble`, `assistant-message`, `answer-body`, `msg-content`, `msg-copy-btn`, `thinking-trigger`, `thinking-expanded`, `settings-tab-*`, `compact-*`, `progress-chip/panel`, `research-trail-*`, `recents-*`, `skills-*`, `ml-*`, `engines-*`, "Reasoning…", "Thought for Ns", "View reasoning"/"Hide reasoning", "Message Ruke", "Send (Enter)", "Settings" (exact).
- Removed features never restored: RetiredFenceBlock 3D/CAD viewers (compat cards stay), cad-studio, anatomy viewer, `coreRouter.ts`; `HeroComposer.tsx` untouched (unused legacy).
- Auto-compact presets stay REAL (32k/64k/128k/256k); V7's fake 131072/98304/65536 never adopted.
- Single main model + prompt contracts untouched; streaming/memoization/deferred-highlighting/offscreen/WebGL-disposal laws untouched.

## 3. Placeholder policy (verbatim)

> "retain visually relevant V7 features that are genuinely planned but unimplemented; append small `(ph)` beside labels. Specs: ~10–11px font size, normal weight, ~35–40% opacity, theme-aware text color, minimal spacing, NO colored background, NO border, NO bright warning colors."

Centralized in `components/ui/Placeholder.tsx` (styles `.ph` in tokens.css). Full inventory in `UI_PLACEHOLDERS.md`.

**Inert-disabled law**: voice inputs + Plugins stay inert with "— coming soon" titles, NO `(ph)`.

## 4. Settled deviations (documented decisions)

1. V7 fake composer-meta spans → REAL token meter + REAL model alias.
2. Fake progress ribbon excluded (not implemented, not `(ph)`).
3. Composer bar is a BLOCK over an inner flex row (V7 keeps flex).
4. Home meta row sits OUTSIDE the composer shell (same visual position).
5. Send glyph CornerDownLeft/Send → **ArrowUp** (V7 :1817 up-arrow) — intentional.
6. Textarea autosize caps 112 (bar) / 145 (hero) match CSS max-heights.
7. `TokenMeterSnapshot` extended with `modelAlias` (real data, read-only route).
8. Bar focus-within has no ring (V7 `box-shadow:none`).
9. Menus keep Ruke item metrics; `.composer-menu` sets no base item colour.
10. `.composer .meta-pill:hover` → theme-text; `.home-meta-pill:hover` → theme-text-soft (each faithful to its own V7 layer).
11. Non-send icons 16px (Tailwind `w-4 h-4`) vs V7 19px; `.send .ui-icon` = 19px.
12. `.meta-icon-btn` 30×30 r8 (Ruke sidecar context) vs V7 in-shell 32×36 r7.
13. Bar send flex-basis normalized to 36px.
14. `.composer-meta` padding 8px 4px 0 vs V7 margin 5px/12px; gap-1.5 kept.
15. No hover rule on the filled send (every V7 hover pass loses to the `!important` fill).
16. Hero plus lost the `plusOpen` active border (aria-expanded conveys state); effort pill active bg dropped.
17. Top bar IN-FLOW (56px, no border), not V7's absolute overlay — preserves scroll-follow geometry.
18. Landing IN-FLOW inside the scrollable message area — home-open law holds because the bar renders only with messages.
19. Reasoning trigger stays a real `<button class="thinking-trigger">` ("View reasoning"/"Hide reasoning"); V7's `<details>/<summary>` label NOT adopted — elapsed "Thought for Xm Ys" rides beside the label from real `reasoningMs`.
20. `msg-copy-btn` keeps visible Copy/Copied/Failed text states inside V7 msg-tools metrics (V7 icon-only + tooltip).
21. Bubble max-width 85% at all breakpoints (old `md:75%` override dropped — V7 final).
22. `.wr-action` (SourcesFooter in msg-tools) keeps web-results.css styling.
23. Chat column 768 → 860px (`.chat-column` = min(`--reading-max`, 920)); composer stack aligned to the same column.
24. Settings panels render conditionally (no `.panel` display toggling).
25. Seg/switch active state keys on `aria-pressed`/`aria-checked`; `.theme-card`/nav keep `.active` for V7 border/outline law.
26. Modal shadow uses `--theme-shadow` (V7 raw black .72 too heavy on beige); `.select` keeps a 1px border (discoverability on beige).
27. `md-link` underlined (V7) instead of plain; `md-image` borderless r10; date/time `color-scheme:dark` removed (follows root).
28. Progress chip WHITE treatment PRESERVED on dark themes via `--progress-chip-*` vars (progress-panel.spec pins computed white border/text — explicit user requirement); beige-only fallback to theme tokens.
29. ChatInput drag overlay keeps `bg-black/85` (transient dim); `shadow-black/NN` modifiers dropped where Tailwind precomposed shadows suffice.
30. SkillsModal `accent-indigo-500` → `--theme-switch` accent (monochrome law).
31. Semantic reds/ambers (delete ToolBtn, failed divider, capability status, widget errors) kept.
32. Two "Settings" entry points: topbar gear (auto-compact.spec pins `header [aria-label="Settings"]`) + profile-row gear (V7 :1714, user request) — same modal via `lib/ui/openSettings.ts` event.
33. Reasoning Copy button removed on user request (G); Reasoning settings tab removed on user request (H); Project/Manual home pills removed on user request (F); quiet chips removed on user request (B) with prefill plumbing kept.

## 5. Validation results

**Static gates (all green, final tree):**
- `npm run typecheck` → EXIT 0.
- `npm test` → **2869 passed / 25 skipped / 0 failed** (two consecutive clean runs; one earlier run had a single flake caused by Strata `:8080` going down mid-suite, absent on re-runs).
- `npm run build` → EXIT 0.

**Exclusive Playwright batches actually run (launcher, foreground, lock-checked):**
- conversations-crud **7/7** (after the stacking-context fix, §7), skills **3/3**, composer-send-gate **3/3**.
- recents-controls **6/6**, recents-modal **5/5**, multi-select-delete **2/2** (after locator repair), edit-stop-collapse **3/3** (after law-alignment repair).
- interactive-ui + progress-panel + token-meter **9/9**; settings-stats **3/3** (after ledger + locator repairs).
- greeting **2/2** (live model), reasoning-test **1/1** (live model).
- **Not run (stopped on user instruction 2026-12-09)**: auto-compact spec UI flow, browser-scope-matrix. → manual testing territory.

**Manual-testing checklist (for the user):** Settings modal (all panels, theme switch incl. beige, Profile rename live-updating sidebar+greeting), composer plus menu (V7 metrics), item menu clicks, reasoning block expand + elapsed, scroll with long tables (composer stays anchored), profile gear opens settings, two-gear ambiguity is intentional.

## 6. User requests log (2026-12-09, mid-turn) — all resolved

A focus outline fix · B quiet chips removed · C item menu V7 law · D profile gear at Apps position · E composer menu V7 metrics · F Project/Manual pills removed · G reasoning Copy removed · H Reasoning settings tab removed · **I model name live-fetched** (verified no hardcode existed; route now prefers `{origin}/v1/models` — a `status.value==="loaded"` row first, else `data[0].id` — falling back to `/props` model_alias; probe confirmed Strata exposes both) · J long-turn scroll/composer overflow fixed (`min-h-0` on `<main>`) · K profile row: "· Free" removed, dynamic name (`lib/user.ts` + `rukeProfileName` + event), Settings → Profile panel renames it live.

## 7. Root causes found during validation (real regressions, fixed)

1. **Stacking-context trap**: `.sidebar .chat-item .more { transform: translateY(-50%) }` created a stacking context that trapped the open item menu's `z-50`; later sibling rows (`position:relative`) painted and hit-tested ABOVE the transparent-box menu → clicks landed on the wrong row (conversations-crud 60 s timeouts). Fixed with `margin-top: -12px` centering (no context). 7/7 green after.
2. **Missing `min-height:0` on `<main>`**: flex-column child grew to content → message scroller never shrank → composer bar pushed past the `overflow:hidden` clip and the list stopped scrolling internally (user report J). Fixed with `min-h-0`.

## 8. Stale-spec repairs (documented, not weakenings)

1. `multi-select-delete.spec` — loose `text=/Delete .* conversation/` matched the sidebar's concatenated text (select-strip "Delete N" + corpus title "General Conversation") → strict-mode violation; scoped to the dialog heading. Intent unchanged.
2. `edit-stop-collapse.spec` mid-stream test — predates the F153 law (useChat refuses edits while a turn generates, recorded 2026-11-23 to prevent history destruction); realigned to the law: mid-stream edit refused → turn completes intact; post-completion edit truncates + regenerates. Both phases pass.
3. `settings-stats.spec` — ledger allowlist missing `ocr_engine` (declared by the TS oracle `lib/settings/client.ts:22`, saved by the engines panel); added + value check. Gear locator scoped to topbar (two gears now exist).
4. `ocr-tesseract-only.spec` — same gear scoping (preventive; spec not re-run).

## 9. Known gaps

- auto-compact UI flow + browser-scope-matrix unverified (stopped on instruction) — manual.
- Strata inference backend idle (`:8080` ECONNREFUSED) at report time; live-model journeys were green earlier in the session while it was up.
- User's screenshot evidence came from an older build (item menu showed a "Build" row absent from the tree); several screenshot artifacts (bordered hero "+") were already fixed in the current tree.