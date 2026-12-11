//! Decision Engine contract — mirror of `lib/decision/types.ts`.
//! Field order of [`DecisionEnvelope`] matches the TS construction sites
//! (`passthroughEnvelope` in the chat route and `getDecisionSync`) so the
//! serialized object order is byte-comparable for the Part 2 goldens.

use serde::{Deserialize, Serialize};

/// The single chat mode from `RENDERER_MODES` (2026-12-09 cleanup: the
/// artifact renderers — Excel/Docs/Pdf/Ppt/Chart/HtmlRender and the retired
/// 3D/CAD/anatomy spellings — are gone; the one plain-chat mode remains).
pub const RENDERER_MODE_STRS: [&str; 1] = ["standard_chat"];

/// Legacy read-boundary spellings (`LEGACY_MODES` in `lib/decision/types.ts`):
/// conversations saved before 2026-12-09 carry `decisionMode: "excel" |
/// "docs" | "pdf" | "ppt" | "chart" | "html_render"`; every legacy value
/// reads as `standard_chat` so old messages keep parsing.
const LEGACY_MODE_STRS: [&str; 7] = [
    "excel",
    "docs",
    "pdf",
    "ppt",
    "chart",
    "html_render",
    "standard_chat",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum RendererMode {
    #[serde(rename = "standard_chat")]
    StandardChat,
}

impl RendererMode {
    pub fn as_str(self) -> &'static str {
        "standard_chat"
    }

    /// Mirror of `isRendererMode`: case-insensitive legacy read; unknown
    /// spellings are simply not a mode.
    pub fn parse(value: &str) -> Option<RendererMode> {
        let lowered = value.to_ascii_lowercase();
        LEGACY_MODE_STRS
            .iter()
            .any(|m| *m == lowered)
            .then_some(Self::StandardChat)
    }

    /// `RENDERER_MODES.filter((m) => m !== mode)` — the single mode leaves
    /// an empty list.
    pub fn disable_validators_for(mode: RendererMode) -> Vec<RendererMode> {
        let _ = mode;
        Vec::new()
    }
}

/// mode -> single core skill (mirror of `MODE_SKILL` in lib/decision/types.ts;
/// null: no decision-engine skill block — the permanent generative-presentation
/// skill is appended to the standing response policy at step 7, not routed here).
pub fn mode_skill(_mode: RendererMode) -> Option<&'static str> {
    None
}

/// mode -> the ONE code fence its renderer accepts (`MODE_FENCE`; null =
/// no fence).
pub fn mode_fence(mode: RendererMode) -> Option<&'static str> {
    let _ = mode;
    None
}

/// JS `JSON.stringify` number rendering: a double with no fractional part
/// inside the safe-integer range prints as an integer literal (`1`, not
/// `1.0`). The repair-passthrough envelope still pins integral 1; since the
/// §4a intent law the decision envelopes carry honest 0.8/0.5 confidences,
/// printed via serde's shortest-roundtrip float formatting (matches JS for
/// the values this field can actually hold, 0..=1 — `0.8` prints as `0.8`).
fn serialize_confidence<S>(value: &f64, serializer: S) -> Result<S::Ok, S::Error>
where
    S: serde::Serializer,
{
    if value.fract() == 0.0 && value.abs() < 9_007_199_254_740_992f64 {
        serializer.serialize_i64(*value as i64)
    } else {
        serializer.serialize_f64(*value)
    }
}

/// The exact `DecisionEnvelope` shape. `null` fields serialize as JSON null
/// (JS writes them explicitly); `lfm_input`/`lfm_raw` are OMITTED unless
/// present (TS `?:` — never emitted on fallback/passthrough envelopes).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DecisionEnvelope {
    pub active_mode: RendererMode,
    /// PART-3 RESOLUTION of the Part-2 parity note: the serializer below
    /// matches JS number rendering byte-for-byte. Post-§4a the decision
    /// fixtures pin the `"confidence":0.8` / `0.5` floats; the integral
    /// branch stays pinned by the ruke-contracts passthrough golden (`1`).
    #[serde(serialize_with = "serialize_confidence")]
    pub confidence: f64,
    pub decided_by: String,
    pub stripped_prompt: String,
    pub skill_to_load: Option<&'static str>,
    pub allowed_code_fence: Option<&'static str>,
    pub disable_validators: Vec<RendererMode>,
    pub enable_validator: RendererMode,
    pub task_constraints: Vec<String>,
    pub extracted_entities: Vec<String>,
    pub lfm_latency_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lfm_input: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lfm_raw: Option<Option<String>>,
}

impl DecisionEnvelope {
    /// Mirror of `passthroughEnvelope(mode, text)` in `app/api/chat/route.ts`.
    pub fn passthrough(mode: RendererMode, text: &str) -> Self {
        Self {
            active_mode: mode,
            confidence: 1.0,
            decided_by: "repair-passthrough".into(),
            stripped_prompt: text.into(),
            skill_to_load: mode_skill(mode),
            allowed_code_fence: mode_fence(mode),
            disable_validators: RendererMode::disable_validators_for(mode),
            enable_validator: mode,
            task_constraints: Vec::new(),
            extracted_entities: Vec::new(),
            lfm_latency_ms: 0,
            lfm_input: None,
            lfm_raw: None,
        }
    }

    /// Mirror of `fallbackEnvelope(message)` in `lib/decision/client.ts`.
    pub fn fallback(message: &str) -> Self {
        Self {
            active_mode: RendererMode::StandardChat,
            // §4a: an uncertain no-intent fallback never claims certainty
            // (mirrors the TS 0.5; the old 1.0 was false confidence).
            confidence: 0.5,
            decided_by: "in-process-fallback".into(),
            stripped_prompt: message.into(),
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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renderer_mode_spellings_roundtrip_and_reject_unknown() {
        for s in RENDERER_MODE_STRS {
            let m = RendererMode::parse(s).expect("mode parses");
            assert_eq!(m.as_str(), s);
            let json = serde_json::to_string(&m).unwrap();
            assert_eq!(json, format!("\"{s}\""));
            assert_eq!(serde_json::from_str::<RendererMode>(&json).unwrap(), m);
        }
        // 2026-12-09: the artifact modes collapsed to the one plain-chat
        // mode. Legacy spellings (LEGACY_MODES) read as standard_chat at
        // the read boundary, case-insensitively; the retired 3D/CAD/anatomy
        // spellings and unknown words parse to no mode.
        for legacy in [
            "excel",
            "docs",
            "pdf",
            "ppt",
            "chart",
            "html_render",
            "Excel",
            "HTML_Render",
        ] {
            assert_eq!(
                RendererMode::parse(legacy),
                Some(RendererMode::StandardChat),
                "legacy read parity for {legacy:?}"
            );
        }
        for bad in [
            "Internal",
            "standard-chat",
            "",
            "3d",
            "excel2",
            "3d_asset",
            "cad_blueprint",
            "anatomy",
        ] {
            assert_eq!(
                RendererMode::parse(bad),
                None,
                "isRendererMode parity for {bad:?}"
            );
        }
    }

    #[test]
    fn mode_tables_match_typescript_baseline() {
        // Frozen snapshot of MODE_SKILL / MODE_FENCE in lib/decision/types.ts
        // (the single mode names no decision-engine skill and no renderer fence;
        // the generative-presentation skill rides the standing policy block).
        assert_eq!(mode_skill(RendererMode::StandardChat), None);
        assert_eq!(mode_fence(RendererMode::StandardChat), None);
    }

    #[test]
    fn disable_validators_is_empty_for_the_single_mode() {
        assert_eq!(
            RendererMode::disable_validators_for(RendererMode::StandardChat),
            Vec::new()
        );
    }

    #[test]
    fn envelope_serialization_field_order_null_and_omission_golden() {
        let env = DecisionEnvelope::passthrough(RendererMode::StandardChat, "make a spreadsheet");
        let json = serde_json::to_string(&env).unwrap();
        assert_eq!(
            json,
            r#"{"active_mode":"standard_chat","confidence":1,"decided_by":"repair-passthrough","stripped_prompt":"make a spreadsheet","skill_to_load":null,"allowed_code_fence":null,"disable_validators":[],"enable_validator":"standard_chat","task_constraints":[],"extracted_entities":[],"lfm_latency_ms":0}"#
        );

        // Optional diagnostics: ABSENT (not null) when never set; explicit
        // JSON null when set to Some(None) (TS `lfm_input: null`).
        let mut d = DecisionEnvelope::fallback("hi");
        d.lfm_input = Some(None);
        let v: serde_json::Map<String, serde_json::Value> =
            serde_json::from_str(&serde_json::to_string(&d).unwrap()).unwrap();
        assert_eq!(v["lfm_input"], serde_json::Value::Null);
        assert!(
            !v.contains_key("lfm_raw"),
            "omitted field must not serialize"
        );
    }

    #[test]
    fn confidence_js_number_rendering_integers_and_floats() {
        // JSON.stringify(1) == "1"; JSON.stringify(0) == "0"; JSON.stringify(0.85) == "0.85".
        let mut env = DecisionEnvelope::fallback("hi");
        for (value, expect) in [
            (1.0, "\"confidence\":1"),
            (0.0, "\"confidence\":0"),
            (0.85, "\"confidence\":0.85"),
        ] {
            env.confidence = value;
            let json = serde_json::to_string(&env).unwrap();
            assert!(
                json.contains(expect),
                "confidence {value} must serialize as {expect}: {json}"
            );
        }
    }
}
