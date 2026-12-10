//! `MODE_CONTRACTS` — the per-mode output-contract blocks
//! (`lib/decision/contracts.ts`). The exact bytes live in
//! `contracts_generated.rs`, emitted by importing the live TS module in
//! `rust-backend/scripts/gen-mode-contracts.mjs`; NEVER hand-edit or
//! hand-copy them. The 2026-12-09 cleanup removed every artifact contract
//! and the D-070 fence catalogue: the plain-chat mode names no fence, so
//! `MODE_CONTRACTS.standard_chat` is `null` (no contract block).

use ruke_contracts::decision::RendererMode;

/// `MODE_CONTRACTS[mode]` lookup — `None` mirrors the TS `null`.
pub fn mode_contract(mode: RendererMode) -> Option<&'static str> {
    let _ = mode;
    None
}
