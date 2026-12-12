# Ruke WebUI — codebase state

Updated: 2026-12-11 (generative-presentation engine + F155 final visual/interaction fix).
Branch `local`; audit base `3daa8df`, HEAD `10d5b45` ("Restructured the whole UI" = V7
migration). All cleanup and engine changes are left **uncommitted** for local review.

## What ships now — a small Next.js + Rust app

**Kept product surface**
- Chat: streaming + Stop, provider/model selection + settings, reasoning controls,
  context/compaction, conversation history/titles, conversation isolation, ordinary
  Markdown + code (copyable fenced source), user-installed skills, web search with
  citations, source cards, direct-URL reading, caches, internal search/web-tools RPC.
- Uploads: supported text/document files (pdf via unpdf, docx/pptx/xlsx via bounded ZIP,
  plain text/CSV/code/notebook/archives via 7zip-bin + node-unrar-js) and images
  (sharp + heic-decode + decodeIco) flowing as `image_url` parts to the vision model.
- Scanned PDFs (no text layer) raise the honest limitation and suggest sending the page
  as an image; partial coverage carries a `[PDF coverage: N of M …]` label. No OCR engines,
  no `[page N | read by: <engine>]` provenance headers.
- Media (audio/video) uploads are refused early, client + server, with the capability note
  (`… is audio|video — this app reads text, documents and images …`), a 422 from
  `/api/files/extract`, an errored attachment chip, and zero model turn / zero worker.
- Documents: one dispatcher `lib/server/extract/index.ts`, one reader per path
  (`pdf.ts`, `office.ts`, `image.ts`), page/slide/sheet order and table/cell text
  preserved; `/api/files/extract` is the single route.
- Web search: `lib/web-search/`, `web_search`/`read_page`, citations, agentBrowser.ts,
  progress + cancellation; attachments-only sends never route to web search.
- Rust workspace: `ruke-server`, `ruke-decision`, `ruke-contracts`, `ruke-core`,
  `ruke-skills`, `ruke-attach` (ruke-browser, ruke-websearch gone). `npm run dev` starts
  Next + Rust with ZERO Python/uv startup, model downloads, or heavyweight jobs.
- Long-document follow-ups, document text indexing, old text indexes, live
  `/api/internal/embed` (Node query embedder), upload abort/cleanup, MIME/signature
  checks, safe filenames, bounded limits.

**Removed end to end**
- Artifacts (HTML, chart, mermaid, widget, PDF/Word/PPT/XLSX/Power BI/resume viewers):
  `app/api/documents/*`, `lib/documents/*`, `components/render/*` viewer blocks,
  `lib/render/{htmlSrcDoc,fenceRepair,schemas,demoShowcase,registry}.ts`,
  `styles/document-viewers.css`, `hooks/useElementFullscreen.ts`, `__tests__/documents/`,
  `__tests__/render/*`, fence-repair-rounds + artifact-intent/generalization/multi-deliverable
  tests, `tests/pptx-5a.spec.ts`. `FenceRouter.tsx` = TreeBlock + CodeBlock; every fence is
  escaped source, zero preview iframes; retired `x-decision-mode` strings normalize at the
  read boundary (`standard_chat` is the single mode; LEGACY_MODES normalize;
  `build_decision_skill_block` returns None — no `<decision_skill>` injection row).
- Media backend: FFmpeg/FFprobe, Whisper/faster-whisper/CT2, Parakeet/NeMo, PaddleOCR,
  Tesseract deployments/jobs/bootstrap/health/settings; audio/video picker paths,
  timestamps/timelines, frame seeking, region/audio rereads; `document-capability.ts`,
  `speech-capability.ts`, media-only `lib/server/attachindex/` parts, `ruke-attach`
  media turns, `ruke-server/src/chat/{audio,frame_seek,reread}.rs`.
- Python stack: `python-backend/` git rm'd, `ml_bridge.rs`/`ml_job.rs` +
  `/api/ruke/ml-*` routes gone, ML status/settings UI gone, root `engine/manifest.json`
  git rm'd, OCR/ASR provisioning scripts gone, dev-supervisor python strip;
  automatic Strata unload/reload + handoff-lease machinery removed
  (`llm-lease.ts`, `capabilityStatus`, `mlStatusPoller`, `CapabilityStatusPanel`,
  `EnginesSettings`); ordinary shared inference admission + cancellation kept.
- Browser: TopBar toggle/panel/policy UI, BrowserCards, `components/browser/`,
  `lib/browser-client/`, `styles/browser-panel.css`, `app/api/browser/*`, Rust browser
  routes/WebSocket/session/ticket/policy/control, `ruke-browser` crate,
  `chat/browser_loop.rs`, browser-only MCP/CDP + `@playwright/mcp`, tools, event types,
  shortcuts, settings, interactive-browser task-scope branch; `browser_session` replaced
  by neutral `conversation_id` (captured, sliced(0,200), deleted before upstream);
  `browser_armed` + browser-only SSE events gone. `RUKE_BROWSER_BRIDGE_*` still protects
  internal web + embedding RPC.
- Dependencies removed (project scope, lockfile refreshed): `@ffprobe-installer/ffprobe`,
  `@office-kit/pptx`, `@playwright/mcp`, `docx`, `exceljs`, `ffmpeg-static`, `mermaid`,
  `pptxgenjs`, `xlcalc`. Kept: `unpdf`, `fflate`, `7zip-bin`, `node-unrar-js`,
  `sharp`, `heic-decode` (+ next/react/zod/playwright/shiki/katex/crawlee/ghostery/
  huggingface-transformers/better-sqlite3/idb-keyval/impit/linkedom/lucide-react/
  p-limit/pino/tailwind-merge/tldts/turndown/wreq-js/youtubei.js).
- Docs: single `docs/state.md` (this file); every other docs `.md` git rm'd.
  `.cskills/`, `.cskills-scenarios/` and their `skills-lock.json` entries wiped;
  repo `.html` files deleted (2 tracked fixtures under
  `docs/overnight/fixtures/f78/all-readers/` stay). CLAUDE.md, AGENTS.md and
  installed-skill `SKILL.md` files untouched.
- Settings contract (both sides): `RETIRED_KEYS = ["hf_token","model_mirror",
  "hf_token_set","speech_model","ocr_engine"]` purge on read, ignored on write;
  `SettingsShape::default()` serializes `{}`; manifest regenerated
  (`npm run contracts:generate`, 16,336 bytes, 0 `speech_model`/`ocr_engine`),
  `contracts:check` OK, `settings_shape_field_ledger` green.
- Rerank contract: `RerankReport` modes `not_attempted | structural_selection | rrf_only`;
  `RERANK_NO_ROUTE_REASON` (TS) is byte-identical to `NO_RERANK_ROUTE`
  (`ruke-attach/src/turn.rs`); the `[ranking: …]` honesty line stays out of the
  `[coverage: …]` marker, ASCII-only. `ml-job.ts`/`rerank.ts` + rerank tests git rm'd.

## Generative presentation engine (added 2026-12-10, final fix 2026-12-11 — F155)

- One reserved ` ```visualize ` fence (`lib/render/visualize.ts`) renders a self-contained
  HTML/CSS/JS fragment inside an opaque-origin sandbox iframe (`sandbox="allow-scripts"`,
  never `allow-same-origin`, CSP `default-src 'none'; script-src 'unsafe-inline';
  style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'`), mounted via
  `components/render/GeneratedVisual.tsx` from `FenceRouter`/`UniversalResponseRenderer`;
  every other fence stays escaped source (html-isolation law intact).
- Host bridge `window.ruke.saveState/submit/sendMessage/getState/resolveAsset`
  (postMessage validated by `event.source === iframe.contentWindow` + stable
  `deriveVisualizeId` = cyrb53(messageId + NUL + source)); interaction state persists on
  `Message.vizState` and a compact `visualize_context` (submitted = UNTRUSTED USER DATA)
  rides the next turn. Heartbeat 3 s → stale 9 s → watchdog fallback; ready watchdog 6 s.
- F155 fixes (all uncommitted): RC1 mount-frozen `initialState` (`useState` initializer) —
  `saveState` during a drag no longer rebuilds srcdoc and reloads the live iframe;
  RC2 note-only `VisualFallback` (no `<pre>{source}</pre>` leak) + `isMalformedVisualSource()`
  gate (script/comment-only fences recover immediately, never mounted); RC3–RC5 skill
  rewrite of `.cskills/generative-presentation/SKILL.md` (8,903 UTF-16 units ≤ 9,000 Rust
  `load_core_skill_bundle` cap, F154 guard pinned): self-containment law (no orphaned
  out-of-fence `<script>`), math-stays-native law, 7-step SVG geometry with margin
  reservation + computed `viewBox` + precise anchors, dark-primary structural tokens
  (`--viz-structure/-dark/-mid`, `--viz-error`; `.viz-node--dark/--mid/--selected`,
  `.viz-fill-dark/-mid`, `.viz-annotation`, `.viz-connector--active`, `.viz-error-text`).
- Image retrieval pipeline shipped end to end (`collectPageImages` → read_page `images`
  envelope → `image:<url>` resolved host-side via SSRF-guarded `/api/visual-asset`,
  `attachment:<name>` = upload dataUrl); live adoption by the model was 0 in every row of
  both runs (F155-variance).
- Evidence: baseline vs after exclusive-Playwright ledgers
  `.data/quality-runs/generative-ui-quality-{baseline,after}.jsonl` +
  `quality-{baseline,after}-<id>[-visual|-interact].png`; 12 fixture prompts in
  `tests/fixtures/generative-ui-quality-prompts.json`; visual-emission rate 7/12 → 10/12,
  f:0 on all after rows; `tests/visualize-fence.spec.ts` mocks pin RC1/RC2 regressions.

## Golden replay + fixtures

- `rust-backend/fixtures/attachments/*.json` record TS-run upstream bodies;
  `common/mod.rs` asserts byte-identical forwarded bodies; fixtures are NEVER
  hand-edited (re-record seams: `RUKE_GOLDEN_UPDATE=1 npm test --
  __tests__/rust-golden/<suite>.test.ts`, `RUKE_WRITE_STORE_FIXTURE=1 npx vitest run
  __tests__/rust-golden/store-fixture.test.ts`).
- `fixtures/media/measured-prefix-v1.json` (TS↔Python answer key) git rm'd with the
  Python backend; `fixtures/task-scope/cases.json` remains the shared web-search
  task-scope corpus (`__tests__/decision/task-scope.test.ts`).

## Tests

- Vitest suites updated for the collapsed decision/render surface; Playwright specs
  updated: `tests/file-reading.spec.ts` (media 422 + chip refusal), `tests/render.spec.ts`
  + `tests/regression_modalities.spec.ts` (every fence kind → copyable source, zero
  iframes, zero `/api/documents/*` routes), `tests/html-isolation.spec.ts`,
  `tests/progress-panel.spec.ts` (`standard_chat` labels, no Outputs section),
  `tests/composer-send-gate.spec.ts`, `tests/fr-f153-live.spec.ts` (kept the
  navigation-ownership law + batch identity; Parakeet/handoff rows retired),
  `tests/fr-live-regression.spec.ts` (text-reader rows kept; fr-U*/fr-V* ASR rows
  retired; fr-P10 = scanned-PDF limitation refusal; fr-P11 = native text, no OCR
  provenance). Browser specs (browser-easy/medium/hard/model-acceptance/scope-matrix,
  tier3b-live, fr-short-av, interactive-ui) + `tests/browser-e2e-helpers.ts` git rm'd;
  `tests/fr-f152-live`, `tests/fr-gpu-handoff`, `tests/ocr-tesseract-only` removed with
  the Python backend.
- Evidence ledgers preserved under `docs/overnight/` (`logs/`, `probes/`,
  `file-regression-fr-20261122a/*.txt|*.jsonl`, `fixtures/`).

## Gates

- `npx tsc --noEmit` — 0 errors; `npm run contracts:generate` + `contracts:check` OK;
  `cargo fmt -p <crate>` (per-crate, never `--all`) + `cargo test` green for
  ruke-contracts/ruke-core/ruke-attach/ruke-server (server via `CARGO_TARGET_DIR=.data/tmp/cargo-cleanup`
  while the live dev-supervisor holds `ruke-server.exe`).
- Exclusive Playwright (`scripts/run-browser-e2e-exclusive.ps1`, owns
  `.ai-coordination/playwright.lock`) runs ONCE at the very end of the run; on failure
  all issues are fixed in one pass and the suite is rerun exactly once.

**Final run evidence (2026-12-10):** full Vitest sweep `Test Files 170 passed | 2 skipped
(172)`, `Tests 2170 passed | 19 skipped (2189)`; `npm run build` exit 0; `tsc` exit 0;
`cargo test` green — ruke-contracts/ruke-core/ruke-attach/ruke-decision/ruke-skills
(193 passed, 0 failed) and ruke-server via the tmp target dir (248 passed, 0 failed);
`contracts:check` OK (`contracts_generated.rs` + `manifest.json` up to date). The final
exclusive Playwright pass: run 1 failed `tests/fr-f153-live.spec.ts` fr-F153d (it pinned
the legacy Tailwind `bg-white/[0.07]` active class; the V7 restructure styles the active
sidebar row as `chat-item active`); fixed in one pass, reran exactly once →
`1 passed`, exit 0, lock released. The launcher's param-block trailing comma
(PowerShell 5.1 parse error) was fixed in the same pass.

**F155 run evidence (2026-12-11):** `tsc --noEmit` 0; `__tests__/render/visualize.test.ts`
41/41 (incl. 4 `isMalformedVisualSource` tests + the 9,000-unit skill-cap guard); full
Vitest `2232 passed / 0 failed` (19 skipped); goldens re-recorded via the sanctioned TS
seam `RUKE_GOLDEN_UPDATE=1 npx vitest run __tests__/rust-golden/` (56/56, skill body
embedded in the standing block) then clean rerun 56/56 determinism; `cargo test -p
ruke-server` (tmp target dir) lib 211/0 + attachment_replay 6/0 + golden_replay 19/0
byte-identical; `contracts:check` OK. Exclusive live batches (`QUALITY_RUN_TAG=baseline`
then `=after`, 12 ids, 4-id batches under the launcher): after ledger 10/12 visuals,
f:0 everywhere, interaction steps ok:true on algorithm-animation/logistic-map/
computing-timeline; open model-variance rows recorded in `testing/ISSUES.md` F155-variance.

**F156 run evidence (2026-12-11, final presentation + context-integrity brief):**
`tsc --noEmit` 0; targeted `__tests__/render/visualize.test.ts` 42/42 (shrink-law +
padding guards + 9,000-unit skill cap) + `__tests__/render/prose-sanitize.test.ts` 8/8 +
`__tests__/chat/payload-hygiene.test.ts` 3/3 = 53/53; full Vitest `2244 passed / 0 failed`
(19 skipped); goldens re-recorded via the sanctioned TS seam
`RUKE_GOLDEN_UPDATE=1 npx vitest run __tests__/rust-golden/` (56/56, skill body 8,960
units) then clean rerun 56/56; `cargo test -p ruke-server` (tmp target dir) lib 212/0
(incl. NEW `standing_block_carries_no_development_instruction_text`) + integration
1+2+6+19+3+6 all 0 failed (first cold run showed an unreproduced 211/1 flake — 12+
reruns green); `rustfmt --edition 21 --check` policy.rs clean; `contracts:check` OK.
Exclusive live batch (`QUALITY_RUN_TAG=f156`, Playwright lives 2/3 spent — life 1
consumed by the unified plugin-factory crash, fixed in one pass, life 2 = full batch):
12/12 rows, visuals 10/11, f:0, pageErrors 0 on every row, steps ok on neural-net +
logistic-map, img:0/0, avg 3,848 in / 4,983 out / 255 s. Open model-variance rows
(blank-top `100vh` stages — new skill law shipped post-batch, not yet live-verified;
raw-TeX on one dev-mode run; algorithm-animation v:0) recorded in `testing/ISSUES.md`
F156-variance. NO commits.

**F157 run evidence (2026-12-11/12, final visual quality + styling/leak/blending addenda, 8-defect brief):**
`tsc --noEmit` 0; full Vitest `2250 passed / 0 failed` (19 skipped) incl. NEW
`normalizeVisualizeTagFence` describe (+4) and `mathLoader.test.ts` (+2); goldens
re-recorded via sanctioned seam `RUKE_GOLDEN_UPDATE=1 npx vitest run __tests__/rust-golden/`
(56/56; skill body + tool-description bytes flow into fixtures; 30 files changed) then
clean rerun 56/56 byte-stable; `cargo test -p ruke-server` (tmp target dir) lib 212/0 +
integration 1+2+6 all 0 failed; `rustfmt --edition 2021 --check` web_loop.rs + policy.rs
clean; `contracts:check` OK; TS⇄Rust guidance byte-parity probe
`__tests__/web-search/web-tools.test.ts` 76/76 (NEW "photographs … REQUIRED" line in
BOTH owners); skill body **8,973/9,000 UTF-16 units** (consolidated: geometry/viewBox/
≥6px-blending/NaN+state-shape/image-chain/100vh/self-containment/tag-form laws,
aesthetic laws merged into "Color and theme", no new section).
Exclusive live acceptance `QUALITY_RUN_TAG=f157f` (initial invocation + two
`--last-failed` append-safe batch continuations per the harness batching law):
15/15 ids, visuals 12/14 visual-expected (excel-pivot + wifi-walkthrough v:0 model
variance; ram-vs-storage v:0 expected), f:0 + pageErrors 0 on EVERY row (crash classes
from images #11/#12 eliminated: NaN labels, `null.value`, `undefined.length`),
no `<visualize>` tag-form leak (fraction-matrix-math v:2), screenshots
`.data/quality-runs/quality-f157f-<id>[-visual|-interact].png` verify the styling addendum
(transparent bg, no bright-fill selection, no stretched rows, restrained hues) and the
label-blending law. Honest gaps: image adoption STILL `img:0/0` on every photo prompt
across all six lives despite three strengthening passes (defect 3 end-to-end model
adoption OPEN in `testing/ISSUES.md` F157-images); run history f157 15/15 (pre-styling),
f157b OS-sleep abort (7/15, own orphan job drained), f157c harness hydration-race
contamination (fixed with the `toHaveCount(0)` guard), f157d/f157e test-2 model-script
crashes (laws added each pass), f157f green. NO commits.

**F158 (2026-12-12) — final universal visual integration.** Reproduced the reported
failures from the user's own generated masterclass conversation
(`c_sa0r6brjdmxkjsjg1`): the assessment's "controls but no questions" was a MODEL
JavaScript syntax error (`capacitor\\'s` mis-escape closes the single-quoted string,
halting the script — confirmed by `node --check` + an in-browser `error`-event probe),
addressed by a skill law (valid JS + essential content in static markup). Lazy-loading
was refuted as the intermittent-cause candidate. Added ONE bounded ready-recovery
remount + failure diagnostics to `GeneratedVisual` (transient races recover; post-ready
hangs/errors never retry), the renderer-owned expand/collapse control (fullscreen +
fixed focused-view fallback, same mounted iframe, Escape), and the math-in-visual skill
law (Unicode/HTML inside visuals; KaTeX-in-sandbox deferred on the `font-src 'none'`
CSP + size budget). Gates: tsc 0; full vitest 2263/0 (19 skipped); goldens re-recorded +
clean 56/56 byte-stable; cargo ruke-server 212+1+2+6+19+3+6 0 failed; fence spec 15/15;
isolated browser probes + inline/expanded screenshots. Real-model exclusive-launcher
battery still pending. Skill body 8,942/9,000 units. NO commits.

## F159 (2026-12-12/13) — universal visual intelligence + retrieval fix

§1 root cause CONFIRMED and FIXED: the Rust web-loop relay (`web_loop.rs`
`ToolStreamRelay::absorb_delta`) read `frag.get("arguments")` instead of
`f.get("arguments")`, so every Rust-transport tool call reached the TS exec seam
with empty arguments and was rejected `invalid_arguments` pre-execution — introduced
by 4056af2 (2026-12-10) when the relay was inlined into web_loop.rs; the TS twin was
correct, hiding the defect offline. Evidence: conversation `c_sa0r6brjdmxkjsjg1`
ledger (all rejections, requested 0) + model reasoning quoting the seam detail + live
probe fingerprint `rawLen=0` against SSE capture proving valid wire fragments. Fix +
regression `relay_assembles_fragmented_tool_arguments_across_chunk_splits` (captured
production frames, RED→GREEN); kept bounded `argShape` provenance fingerprint (no
payload values). Live tool layer ALIVE after backend restart: web_search ok:true
2→10 retrieved, read_page ok:true. §2–§6 shipped as a consolidated skill rewrite
(8,923/9,000 units): native-first representation ranking, interaction-value rule,
physical/abstract construction laws, junction-vs-crossing, measured geometry
(getBBox/foreignObject/gaps/backing plates/12px floor), grouped-and-tabular layout
law, image authenticity + annotation laws. Gates green (tsc 0, vitest 2265/19/0,
goldens 56/56, cargo all 0, contracts OK). Exclusive live battery + browser image
display verification PENDING (§9). NO commits.
