//! Envelope construction — oracle: `lib/decision/client.ts`
//! (`getDecisionSync` path, which is ALL the live TS route ever calls; the
//! async/worker paths there are inert shims).
//!
//! 2026-12-09 cleanup: the artifact renderers (excel/docs/pdf/ppt/chart/
//! html_render) are gone, so there is nothing to classify. The old §4a
//! intent law (production cues, negation vetoes, source roles, multi-
//! deliverable scans) left with the modes: every turn routes to
//! `standard_chat`, the envelope is built locally in ~0ms, and
//! `stripped_prompt` is the trimmed message verbatim — never rewritten.

use std::time::Instant;

use serde_json::Value;

use ruke_contracts::decision::{DecisionEnvelope, RendererMode};
use ruke_skills::jsstr::js_trim;

/// `getDecisionSync(message, conversationHistory)`. The TS accepts history
/// but never reads it on this path; the parameter is kept for
/// call-compatibility only. Pure string trim — no network, no LFM, no
/// intent scan, near-zero latency.
pub fn get_decision_sync(message: &str, _history: &[Value]) -> DecisionEnvelope {
    // const trimmed = (message ?? "").trim(); the envelope is built from
    // the trimmed text — empty input routes the same as any other turn.
    let trimmed = js_trim(message);
    DecisionEnvelope {
        active_mode: RendererMode::StandardChat,
        confidence: 1.0,
        decided_by: "in-process-standard".to_string(),
        // stripped_prompt is the TRIMMED message -- never rewritten.
        stripped_prompt: trimmed.to_string(),
        skill_to_load: None,
        allowed_code_fence: None,
        disable_validators: RendererMode::disable_validators_for(RendererMode::StandardChat),
        enable_validator: RendererMode::StandardChat,
        task_constraints: Vec::new(),
        extracted_entities: Vec::new(),
        lfm_latency_ms: 0,
        lfm_input: None,
        lfm_raw: None,
    }
}

/// Status + compact-JSON body returned for a `/api/decision`-style POST.
/// `ruke-server` does not wire this route yet (Part 4+); the golden
/// fixtures replay it byte-for-byte against the recorded TS responses.
pub struct DecisionResponse {
    pub status: u16,
    pub body: String,
}

/// Byte-for-byte mirror of `app/api/decision/route.ts`'s POST handler:
/// bad JSON → 400 `{"error":"invalid JSON body"}`; missing/blank message →
/// 400 `{"error":"message required"}`; otherwise 200 + envelope bytes.
pub fn decision_route(raw_body: &str) -> DecisionResponse {
    let started = Instant::now();
    let parsed: Value = match serde_json::from_str(raw_body) {
        Ok(v) => v,
        Err(_) => {
            return DecisionResponse {
                status: 400,
                body: "{\"error\":\"invalid JSON body\"}".to_string(),
            };
        }
    };
    // typeof body === "object" && body !== null ? body.message : undefined
    // — on serde Value, `.get` on a non-object is likewise undefined.
    let Some(message) = parsed.get("message").and_then(Value::as_str) else {
        return DecisionResponse {
            status: 400,
            body: "{\"error\":\"message required\"}".to_string(),
        };
    };
    if js_trim(message).is_empty() {
        return DecisionResponse {
            status: 400,
            body: "{\"error\":\"message required\"}".to_string(),
        };
    }
    // The TS passes history through to getDecision; the sync path ignores
    // it. Ported for fidelity.
    let history: Vec<Value> = parsed
        .get("conversationHistory")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let envelope = get_decision_sync(message, &history);
    // Compact serialization == JSON.stringify; the envelope's serializer
    // is infallible (no user-controlled maps/values).
    let body = serde_json::to_string(&envelope).expect("envelope serialization is infallible");
    // §17: mode/decided_by/latency only — never prompt text or keys.
    tracing::info!(
        active_mode = envelope.active_mode.as_str(),
        decided_by = %envelope.decided_by,
        lfm_latency_ms = envelope.lfm_latency_ms,
        total_ms = started.elapsed().as_millis() as u64,
        "decision served"
    );
    DecisionResponse { status: 200, body }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn envelope_for(message: &str) -> DecisionEnvelope {
        get_decision_sync(message, &[])
    }

    #[test]
    fn every_turn_routes_standard_chat_with_the_verbatim_prompt() {
        for prompt in [
            "Create a PDF report of the quarter",
            "What is a PDF?",
            "Make me a spreadsheet of the figures",
            "Explain a deck of cards.",
            "turn the figures, create a chart",
            "",
        ] {
            let env = envelope_for(prompt);
            assert_eq!(env.active_mode, RendererMode::StandardChat);
            assert_eq!(env.confidence, 1.0);
            assert_eq!(env.decided_by, "in-process-standard");
            assert_eq!(env.stripped_prompt, prompt.trim());
            assert_eq!(env.skill_to_load, None);
            assert_eq!(env.allowed_code_fence, None);
            assert_eq!(env.disable_validators, Vec::new());
            assert_eq!(env.enable_validator, RendererMode::StandardChat);
            assert!(env.task_constraints.is_empty());
            assert_eq!(env.lfm_latency_ms, 0);
        }
    }

    #[test]
    fn decision_route_protocol_strings_are_unchanged() {
        // PROTOCOL: the wire contract (exact 400 strings + envelope bytes).
        assert_eq!(
            decision_route("not json").body,
            "{\"error\":\"invalid JSON body\"}"
        );
        assert_eq!(decision_route("not json").status, 400);
        assert_eq!(
            decision_route("{}").body,
            "{\"error\":\"message required\"}"
        );
        assert_eq!(
            decision_route(r#"{"message":"  "}"#).body,
            "{\"error\":\"message required\"}"
        );
        let ok = decision_route(r#"{"message":"hello"}"#);
        assert_eq!(ok.status, 200);
        assert_eq!(
            ok.body,
            "{\"active_mode\":\"standard_chat\",\"confidence\":1,\"decided_by\":\"in-process-standard\",\"stripped_prompt\":\"hello\",\"skill_to_load\":null,\"allowed_code_fence\":null,\"disable_validators\":[],\"enable_validator\":\"standard_chat\",\"task_constraints\":[],\"extracted_entities\":[],\"lfm_latency_ms\":0}"
        );
    }

    #[test]
    fn history_is_accepted_and_never_read() {
        let history: Vec<Value> = vec![json!({"role": "user", "content": "earlier"}); 1];
        let env = get_decision_sync("hello", &history);
        assert_eq!(env.stripped_prompt, "hello");
        assert_eq!(env.decided_by, "in-process-standard");
    }
}
