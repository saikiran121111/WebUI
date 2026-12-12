import { describe, it, expect } from "vitest";
import { buildStandingPolicyBlock, PRESENTATION_SKILL } from "../../lib/chat/presentation";
import { RESPONSE_POLICY, RESPONSE_POLICY_HEADER } from "../../lib/chat/response-policy";

/*
 * Context-integrity law (brief 2026-12-11 §1).  One observed conversation
 * returned repository-access / coding-tool instructions referencing
 * development-brief section numbers (§9/§10) inside a normal educational
 * answer.  Every production path (TS route builder, standing policy block,
 * compaction snapshot, clock block, decision block, visualize_context) was
 * traced: none injects development text — the contamination text matched the
 * user's OWN brief wording, so the failing conversation's history is the
 * only observed carrier; a fresh conversation was clean.
 *
 * This is the deterministic guard for the separation law: the ACTUAL
 * outgoing standing block (RESPONSE_POLICY + the permanent `.cskills` body,
 * the exact bytes forwarded as the system block) must never contain
 * development-prompt vocabulary.  No persistent payload logging is added —
 * the scan runs in-repo at test time on the constructed block.
 * ⇔ ruke-server/src/chat/policy.rs::standing_block_carries_no_development_instruction_text
 */

const DEV_MARKERS = [
  "CORE RUNTIME GUIDANCE",
  "BEGIN CORE",
  "END CORE",
  "Playwright",
  ".cskills",
  "dev-prompt",
  "development prompt",
  "system prompt",
  "ISSUES.md",
  "STATE.md",
  "AGENTS.md",
  "graphify",
  "cargo",
  "vitest",
  "§",
];

describe("standing policy payload hygiene (§1 separation law)", () => {
  const block = buildStandingPolicyBlock();

  it("is exactly the runtime policy + the runtime presentation skill", () => {
    expect(block.startsWith(RESPONSE_POLICY)).toBe(true);
    expect(block).toContain("# Generative Presentation");
    expect(block).toContain("```visualize");
    expect(block).not.toContain("name: " + PRESENTATION_SKILL); // frontmatter stripped
  });

  it("carries no development-instruction vocabulary", () => {
    const lower = block.toLowerCase();
    for (const marker of DEV_MARKERS) {
      expect(lower, `development marker ${marker} leaked into the standing block`)
        .not.toContain(marker.toLowerCase());
    }
  });

  it("keeps the five standing policy law lines intact", () => {
    expect(block.startsWith(RESPONSE_POLICY_HEADER)).toBe(true);
    for (const law of [
      "at the depth it asks for",
      "stay brief and natural",
      "Do not advertise capabilities",
      "Never describe work that is not actually happening",
      "say so plainly in one line",
    ]) {
      expect(block).toContain(law);
    }
  });
});
