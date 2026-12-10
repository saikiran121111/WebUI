//! `buildDecisionSkillBlock(env, root)` from
//! `lib/decision/skill-loader.ts`. The 2026-12-09 cleanup retired the
//! `.cskills` core tier and every artifact contract, so plain chat loads
//! NO skill block at all — the main model sees the plain conversation with
//! no injected block. `None` is the honest mirror of the TS `null`.

use std::path::Path;

use ruke_contracts::decision::DecisionEnvelope;

/// `buildDecisionSkillBlock`. Always `None`: with the core tier and the
/// contracts gone, `skill_to_load` is null and `mode_contract` is null, so
/// there is nothing to wrap. `root` is kept for call-compatibility.
pub fn build_decision_skill_block(_env: &DecisionEnvelope, _root: &Path) -> Option<String> {
    None
}

/// Same as [`build_decision_skill_block`] with the default project root —
/// the TS's `projectRoot()` (`WEBUI_SKILLS_ROOT` ?? cwd) maps to
/// `ruke_core::config::project_root()` (`RUKE_PROJECT_ROOT` → discovery
/// walk-up → cwd).
pub fn build_decision_skill_block_default_root(env: &DecisionEnvelope) -> Option<String> {
    build_decision_skill_block(env, &ruke_core::config::project_root())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ruke_contracts::decision::{mode_fence, mode_skill, DecisionEnvelope, RendererMode};

    fn envelope() -> DecisionEnvelope {
        DecisionEnvelope {
            active_mode: RendererMode::StandardChat,
            confidence: 1.0,
            decided_by: "in-process-standard".to_string(),
            stripped_prompt: "x".into(),
            skill_to_load: mode_skill(RendererMode::StandardChat),
            allowed_code_fence: mode_fence(RendererMode::StandardChat),
            disable_validators: RendererMode::disable_validators_for(RendererMode::StandardChat),
            enable_validator: RendererMode::StandardChat,
            task_constraints: vec![],
            extracted_entities: vec![],
            lfm_latency_ms: 0,
            lfm_input: None,
            lfm_raw: None,
        }
    }

    #[test]
    fn plain_chat_loads_no_block() {
        let tmp = tempfile::TempDir::new().unwrap();
        assert_eq!(build_decision_skill_block(&envelope(), tmp.path()), None);
    }
}
