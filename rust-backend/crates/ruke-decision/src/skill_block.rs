//! `buildDecisionSkillBlock(env, root)` from `lib/decision/skill-loader.ts`.
//! The decision envelope names no core skill (`MODE_SKILL` is null), so plain
//! chat injects NO decision_skill block. The permanent `generative-presentation`
//! skill (brief 2026-12-10) is appended to the STANDING RESPONSE POLICY at step
//! 7 (ruke-server chat/pipeline.rs ⇔ app/api/chat/route.ts), which keeps the
//! frozen golden contract — skill_to_load, the block sequence, stage frames and
//! anchors — intact. `None` is the honest mirror of the TS `null`.

use std::path::Path;

use ruke_contracts::decision::DecisionEnvelope;

/// `buildDecisionSkillBlock`. Always `None`: the envelope names no skill, so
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