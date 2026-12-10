/**
 * Per-mode output contracts injected by the Decision Engine (one per turn,
 * alongside the single matched core skill). The 2026-12-09 cleanup removed
 * every artifact contract (PDF/DOCX/XLSX/PPTX/HTML/CHART + the D-070 fence
 * catalogue): the plain-chat mode names no fence, so the model writes
 * ordinary Markdown and code.
 */
import type { RendererMode } from "./types";

/** active_mode -> the ONE output contract injected with the matched skill. */
export const MODE_CONTRACTS: Record<RendererMode, string | null> = {
  standard_chat: null,
};
