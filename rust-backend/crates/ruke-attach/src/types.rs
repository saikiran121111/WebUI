//! Mirror of `lib/server/attachindex/types.ts` — READ side only.
//!
//! These are the frozen disk-format types the Node writer produces
//! (`chunks.jsonl` line objects + `meta.json`). Rust never writes an index,
//! so every field is read-tolerant: the format carries no schema/version
//! marker (and Part 5 must NOT add one), so a missing field falls back to
//! the type's natural empty rather than failing the whole read. TS runtime
//! would surface `undefined` and typically throw later (the store's
//! whole-body `try` turns that into `null`); Rust's per-field defaults are
//! a documented deviation that only diverges for files the frozen Node
//! writer cannot produce.

use serde::Deserialize;

/// `IndexChunk` — one line of `chunks.jsonl`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct IndexChunk {
    /// Chunk ordinal. NOTE: this is the chunk's ID, not necessarily its
    /// position in the array — TS `chunks.map(c => c.i)` uses it as the ID
    /// everywhere; retrieve/pack guard on `0 <= i < chunks.len()`.
    pub i: i64,
    pub start_sec: Option<f64>,
    pub end_sec: Option<f64>,
    pub text: String,
    #[serde(default)]
    pub vec: Vec<f64>,
}

/// `FrameEntry` — a scene-change keyframe, `file` relative to the INDEX
/// dir (not to `frames/`).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FrameEntry {
    pub at: f64,
    pub file: String,
    /// F152: document frames name their unit ("slide 1", "sheet 2, cell
    /// C4"); video keyframes carry no label. The label also marks `at` as
    /// a UNIT ORDINAL (page axis) rather than seconds, which is what the
    /// retrieval pairing checks before matching.
    #[serde(default)]
    pub label: Option<String>,
    /// F152: stable region id ("pptx:1:ppt/media/image-3-1.png") for the
    /// targeted reread.
    #[serde(default)]
    pub region: Option<String>,
    /// F152: what the last inspection of this region recorded
    /// ("recognised", "skipped", "ocr_read", "unreadable"). The cached
    /// evidence an explicit reread refreshes; absent for frames written
    /// before the state law.
    #[serde(default)]
    pub state: Option<String>,
}

/// `SpineBlock` — read for the notes pass (chunk range + degrade
/// opening/closing), never for spine building.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpineBlock {
    pub start_sec: Option<f64>,
    pub end_sec: Option<f64>,
    pub chunk_from: i64,
    pub chunk_to: i64,
    #[serde(default)]
    pub keywords: Vec<String>,
    pub opening: String,
    pub closing: String,
}

/// `SpeechCoverage` — `meta.speech` (F153 item 3, ⇔ types.ts): what an audio
/// decode pass ACTUALLY listened to. `examined` spans are spans whose audio
/// was decoded (words found, silence measured, or decode finished with none);
/// `unexamined` is the recomputed complement inside `[0, durationSec]`.
/// `complete` is true only when no gap remains — the one state that lets a
/// timed gap be answered as a MEASURED absence. 2026-12-09: the media
/// workers left, so NEW builds write none of these; old saved indexes keep
/// the saved record, read tolerantly like every other meta field.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpeechCoverage {
    pub duration_sec: f64,
    #[serde(default)]
    pub complete: bool,
    #[serde(default)]
    pub examined: Vec<[f64; 2]>,
    #[serde(default)]
    pub unexamined: Vec<[f64; 2]>,
}

/// `IndexMeta` — `meta.json`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct IndexMeta {
    pub att_id: String,
    pub name: String,
    pub category: String,
    pub created_at: f64,
    pub duration_sec: Option<f64>,
    pub chunk_count: i64,
    pub spine: String,
    #[serde(default)]
    pub spine_blocks: Vec<SpineBlock>,
    #[serde(default)]
    pub frames: Vec<FrameEntry>,
    /// Embedding provenance (F09b). Absent for indexes written before the
    /// stamp existed, in which case the STORED shapes decide usability instead.
    /// Read tolerantly (Option per field) exactly like every other field here.
    #[serde(default)]
    pub embed: Option<EmbedStamp>,
    /// F79: why a published lexical index carries no hybrid stamp — persisted
    /// by the builder and quoted as the disclosed reason. Read tolerantly.
    #[serde(default)]
    pub embed_note: Option<String>,
    /// F153 item 3: audio decode coverage. Absent for every non-audio index
    /// and for audio indexed before the coverage law; read tolerantly.
    #[serde(default)]
    pub speech: Option<SpeechCoverage>,
}

/// `EmbedStamp` - provenance of the vectors an index stores. Written by the
/// Node builder (`lib/server/attachindex/build.ts`); a vector is comparable
/// only with vectors from the same model/pooling/normalization pipeline, so
/// the reader uses this to REFUSE a cross-pipeline dot product rather than
/// silently scoring one.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EmbedStamp {
    pub model: Option<String>,
    pub revision: Option<String>,
    pub dim: Option<i64>,
    pub normalized: Option<bool>,
    pub fingerprint: Option<String>,
}

/// `LoadedIndex` — meta + parsed chunks (assembled by the store, never a
/// single JSON object on disk).
#[derive(Debug, Clone, Default)]
pub struct LoadedIndex {
    pub meta: IndexMeta,
    pub chunks: Vec<IndexChunk>,
}
