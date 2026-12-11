/**
 * Decision-driven skill loader. The DecisionEnvelope names no core skill
 * (`MODE_SKILL` is null — the 2026-12-09 cleanup retired the artifact
 * catalogue), so plain chat injects NO decision_skill block. The permanent
 * `generative-presentation` skill (brief 2026-12-10) is NOT routed through the
 * decision envelope; it is appended to the standing response policy at step 7
 * (lib/chat/presentation.ts ⇔ ruke-server chat/policy.rs), which keeps the
 * frozen golden contract intact. This builder stays `null`, the honest mirror
 * of ruke-decision's `build_decision_skill_block`.
 */
import { type DecisionEnvelope } from "./types";

/**
 * The single system block for this turn: the matched core skill + output
 * contract. With no mode naming a skill, this is always null.
 */
export async function buildDecisionSkillBlock(
  _env: DecisionEnvelope,
  _root?: string,
): Promise<string | null> {
  return null;
}