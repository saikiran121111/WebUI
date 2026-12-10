/**
 * Decision-driven skill loader: the ONE core skill named by the
 * DecisionEnvelope (from the invisible .cskills tier) plus the mode's
 * output contract. The 2026-12-09 cleanup retired the core tier and every
 * artifact contract, so plain chat loads no skill block at all.
 */
import { type DecisionEnvelope } from "./types";

/**
 * The single system block for this turn: matched core skill + active_mode's
 * output contract. With the core tier and contracts gone this is always
 * null — the main model sees the plain conversation with no injected block.
 */
export async function buildDecisionSkillBlock(
  _env: DecisionEnvelope,
  _root?: string,
): Promise<string | null> {
  return null;
}
