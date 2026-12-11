/**
 * The standing generative-presentation block (brief 2026-12-10).
 *
 * The permanent `generative-presentation` core skill (`.cskills`, invisible to
 * the browser) is appended to the ONE standing response policy and injected
 * before the user turn on every model-visible turn. Riding the policy block —
 * rather than a decision_skill envelope block — keeps the frozen golden
 * contract intact (skill_to_load stays null; no new system message, stage frame
 * or anchor), so the model gains presentation judgment without disturbing the
 * recorded wire contract.
 *
 * Byte-parity: `ruke-server/src/chat/policy.rs::build_standing_policy_block`
 * reproduces this from the SAME `.cskills` file with the same frontmatter strip,
 * so the two runtimes inject identical bytes.
 */
import { readFileSync } from "fs";
import path from "path";
import { RESPONSE_POLICY } from "./response-policy";
import { projectRoot } from "../skills/registry";

/** The permanent core skill that carries presentation judgment. */
export const PRESENTATION_SKILL = "generative-presentation";
const CORE_SKILLS_DIR = ".cskills";

let cache: string | null = null;

/** `stripFrontmatter` — leading `---` block only (⇔ ruke-skills core_skill.rs). */
function stripFrontmatter(md: string): string {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
}

/** Read the skill body once (the file is permanent within a session). */
function loadPresentationBody(): string | null {
  try {
    const md = readFileSync(
      path.join(projectRoot(), CORE_SKILLS_DIR, PRESENTATION_SKILL, "SKILL.md"),
      "utf8",
    );
    const body = stripFrontmatter(md);
    return body.trim().length > 0 ? body : null;
  } catch {
    return null;
  }
}

/**
 * The standing system block injected immediately before the user turn: the
 * response policy followed by the generative-presentation skill body. Falls
 * back to the bare policy when the skill file is absent (the answer-shape law
 * still applies; presentation judgment is simply unavailable).
 */
export function buildStandingPolicyBlock(): string {
  if (cache === null) {
    const body = loadPresentationBody();
    cache = body ? RESPONSE_POLICY + "\n\n" + body : RESPONSE_POLICY;
  }
  return cache;
}