# Ruke WebUI — codebase state

Updated: 2026-12-10 (overnight cleanup run). Branch `local`; audit base `3daa8df`, HEAD `10d5b45`
("Restructured the whole UI" = V7 migration). All cleanup changes are left **uncommitted** for
local review.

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
