/**
 * Decision Engine contract — the exact DecisionEnvelope shape shared with
 * ruke-contracts/src/decision.rs. Every routing/mode decision BEFORE the
 * main LLM flows through this envelope; the chat path and the decision log
 * read it, and the 2026-12-09 cleanup collapsed it to the one plain-chat
 * mode (no artifact renderers, no validators to enable or disable).
 */

/** The single chat mode. Legacy names are normalized at the READ boundary. */
export const RENDERER_MODES = ["standard_chat"] as const;

export type RendererMode = (typeof RENDERER_MODES)[number];

/**
 * Read-boundary normalization: conversations saved before 2026-12-09 carry
 * `decisionMode: "excel" | "docs" | "pdf" | "ppt" | "chart" | "html_render"`;
 * every legacy value reads as standard_chat so old messages keep parsing.
 */
const LEGACY_MODES = new Set(["excel", "docs", "pdf", "ppt", "chart", "html_render", "standard_chat"]);

export function isRendererMode(value: unknown): value is RendererMode {
  return typeof value === "string" && LEGACY_MODES.has(value.toLowerCase());
}

/**
 * mode -> single core skill (null: no decision-engine skill block). The
 * permanent `generative-presentation` skill (brief 2026-12-10) is NOT routed
 * through the decision envelope — it is appended to the standing response
 * policy at step 7 so the frozen golden contract (skill_to_load, block
 * sequence, stage frames, anchors) stays intact. See lib/chat/presentation.ts.
 */
export const MODE_SKILL: Record<RendererMode, string | null> = {
  standard_chat: null,
};

/** mode -> the ONE code fence its renderer accepts (null = no fence). */
export const MODE_FENCE: Record<RendererMode, string | null> = {
  standard_chat: null,
};

export interface DecisionRequest {
  message: string;
  conversationHistory?: { role: string; content: string }[];
}

export interface DecisionEnvelope {
  active_mode: RendererMode;
  confidence: number;
  decided_by: string;
  stripped_prompt: string;
  skill_to_load: string | null;
  allowed_code_fence: string | null;
  /** Every mode whose validators/renderers must NOT inspect this turn's stream. */
  disable_validators: RendererMode[];
  enable_validator: RendererMode;
  task_constraints: string[];
  extracted_entities: string[];
  lfm_latency_ms: number;
  /**
   * Diagnostics for the dev-terminal decision table (lib/server/decision-log.ts).
   * Never used for routing; absent on fallback/passthrough envelopes.
   */
  lfm_input?: string | null;
  lfm_raw?: string | null;
}
