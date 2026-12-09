# RUKE UI Placeholders — `(ph)` inventory

**Policy (verbatim)**: "retain visually relevant V7 features that are genuinely planned but unimplemented; append small `(ph)` beside labels. Specs: ~10–11px font size, normal weight, ~35–40% opacity, theme-aware text color, minimal spacing, NO colored background, NO border, NO bright warning colors."

Centralized implementation: `components/ui/Placeholder.tsx` → `<span class="ph" title="Not implemented yet." aria-label="Not implemented yet.">(ph)</span>`, styled by `.ph` in `styles/tokens.css`. Remove a marker only when the feature ships.

## 1. `(ph)`-marked surfaces (planned, unimplemented)

| Surface | Where | Notes |
|---|---|---|
| Projects | Sidebar nav item | inert row; title "Projects — coming soon" + `(ph)` |
| Artifacts | Sidebar nav item | inert row; title "Artifacts — coming soon" + `(ph)` |
| Models | Settings modal nav + panel | panel lead is V7's own planned description |
| Connectors | Settings modal nav + panel | same |
| Mods | Settings modal nav + panel | same |
| Ruke Code | Settings modal nav + panel | session execution / remote control / long-running work |

## 2. Inert-disabled law (NO `(ph)` — "— coming soon" titles only)

- Sidebar: Customize nav item; Account button (profile row); voice input + voice settings (composer, both variants).
- Composer plus menu: **Plugins** menuitem (disabled).
- Home meta row: model pill title "Model selection — coming soon" (pill shows the REAL alias when read, "Local" offline).

## 3. Removed on user request (NOT placeholders — plumbing may stay)

- Quiet suggestion chips (Continue project · Research · Build · Use files) — removed 2026-12-09 ("will add later"); `lib/chat/composerPrefill.ts` + ChatInput's prefill listener kept for re-add.
- Home meta **Project** and **Manual** pills — removed 2026-12-09.
- Reasoning **Copy** button in the expanded reasoning block — removed 2026-12-09 ("we don't need copy for thinking").
- Settings **Reasoning** tab — removed 2026-12-09 (effort lives under the composer input).

## 4. Excluded prototype-only fake data (documented as intentional exclusions, never `(ph)`)

Session rail · command palette · session-menu prototype actions · fake progress ribbon · dummy conversations · fictional model menu (V7 modelMenu rows) · simulated reasoning preview · V7 "General" panel rows (open-last-conversation, keep-sidebar-state, enter-to-send, auto-title) · Personalization panel · V7 attachMenu prototype variants (Files/Image/Folder/URL/From outputs) · V7 toolsMenu prototype rows (Web search/Browser/Code terminal/Connectors/Commands) · fake auto-compact presets (131072/98304/65536).

## 5. Contract anchors that must survive any placeholder edit

Full list lives in the checkpoint memory (`checkpoint-v7-ui-migration.md` §1). Headlines: `send-button`, `token-meter`, `slash-skill-menu`, `effort-toggle`, `attachment-chip`, `file-input`, `messages-scroll`, `user-message-bubble`, `assistant-message`, `answer-body`, `msg-copy-btn`, `thinking-trigger`, `thinking-expanded`, `settings-tab-{context,endpoint,capabilities,engines,appearance,profile,models,connectors,mods,code,shortcuts}`, `compact-*`, `progress-chip/panel`, `research-trail-*`, `recents-*`, `skills-*`, `ml-*`, `engines-*`, `confirm-dialog-confirm`, `profile-name-input`; text: "Reasoning…", "Thought for Ns", "View reasoning"/"Hide reasoning", "Message Ruke", "Send (Enter)", "Settings" (exact, two entry points — see report §4.32).