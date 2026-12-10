/**
 * In-process decision routing (2026-10-22 rewrite; §4a intent law 2026-11-13;
 * collapsed 2026-12-09 when the artifact renderers were removed).
 *
 * The old :8790 Hybrid Decision Engine (a Python worker + a second LFM2.5
 * llama-server on :8791) spent ~1.36 GB of RAM to classify every turn. With
 * the excel/docs/pdf/ppt/chart/html_render modes gone there is nothing to
 * classify: every turn routes to `standard_chat`, the envelope is built
 * locally in ~0ms, and `stripped_prompt` is the message verbatim.
 *
 * `warmupDecisionEngine()` is a no-op kept for import compatibility. No
 * process is ever spawned, no port is ever probed.
 */
import { childLogger } from "../server/logger";
import {
  RENDERER_MODES,
  isRendererMode,
  type DecisionEnvelope,
  type RendererMode,
} from "./types";

const log = childLogger("decision");

/**
 * No Python, no second LLM, no intent scan: the envelope is built locally.
 * `stripped_prompt` is the message verbatim — the main model (:8080) decides
 * what to render from the user's own words.
 */
export function getDecisionSync(
  message: string,
  _conversationHistory: { role: string; content: string }[] = [],
): DecisionEnvelope {
  return envelopeFor((message ?? "").trim());
}

// Keep the import surface for app/api/chat and app/api/decision.
async function getDecisionShim(
  message: string,
  conversationHistory: { role: string; content: string }[] = [],
): Promise<DecisionEnvelope> {
  return getDecisionSync(message, conversationHistory);
}
export { getDecisionShim as getDecision };

/** Kept for import compatibility — nothing spawns anymore. */
export function warmupDecisionEngine(): void {
  log.info("warmupDecisionEngine is a no-op since 2026-10-22 (in-process routing)");
}

/** The one plain-chat envelope; empty input routes the same as a miss. */
function envelopeFor(message: string): DecisionEnvelope {
  return {
    active_mode: "standard_chat",
    confidence: 1,
    decided_by: "in-process-standard",
    stripped_prompt: message, // never rewritten
    skill_to_load: null,
    allowed_code_fence: null,
    disable_validators: RENDERER_MODES.filter((m) => m !== "standard_chat") as RendererMode[],
    enable_validator: "standard_chat",
    task_constraints: [],
    extracted_entities: [],
    lfm_latency_ms: 0,
  };
}

/** A no-op envelope that keeps chat alive when nothing matches. */
export function fallbackEnvelope(message: string): DecisionEnvelope {
  return { ...envelopeFor(message), confidence: 0.5, decided_by: "in-process-fallback" };
}

// The legacy `isRendererMode` re-export (used by app/api/chat passthrough).
export { isRendererMode };
