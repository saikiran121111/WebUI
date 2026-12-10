//! answer_release.rs — WS06 (audit 2026-11-05 item 6): the grounded answer
//! RELEASE check for research turns (⇔ TS `lib/chat/answer-release.ts`).
//!
//! Audit law (verbatim): "server-enforced action/citation/claim checks before
//! releasing final research assertions, including the normal finish path. A
//! prompt or attached ledger is not enforcement. Buffer answer units or use a
//! bounded draft/verify/release phase; repair or qualify unsupported claims."
//! The guidance text already TELLS the model these laws; this module ENFORCES
//! them on what the model actually streamed — [`crate::chat::web_loop`]
//! buffers each round's content, audits it here, and only then releases.
//! Post-MHR-A (2026-11-05) the loop is armed for EVERY progress-path chat
//! turn (no gate prefetch; the model directs the tools); the legacy
//! stream:false plain forward never runs here.
//!
//! Enforcement is deterministic — never a vibes-model call. MHR-F (WS26,
//! 2026-11-06) split the checks by OWNER:
//!  R1 CITATION INTEGRITY (the harness's, enforced at release): every [S#]
//!    marker must resolve to a citation the SERVER minted (pipeline bundle
//!    or tool-minted seeds). The [S#] grammar is a server mint, so an
//!    unresolvable marker is a broken REFERENCE — its bytes are stripped
//!    (whitespace/punctuation residue cleanup only). The sentence's words
//!    are otherwise released UNTOUCHED: the harness never qualifies a claim
//!    "(unverified)", and a minted citation is NEVER removed, moved or
//!    altered — even when an adjacent marker in the same sentence is fake.
//!  R2 SEMANTIC SUPPORT (the model's; diagnosis CLOSED to log telemetry
//!    by the 2026-11-13 brief): the volatile-claim detectors (currency/
//!    percent/rating/temperature/date/coordinate/price- or weather-word +
//!    digit, no resolving [S#]) live in diagnose_research_answer ONLY —
//!    written to the SERVER LOG (tracing::warn!), never to the model,
//!    never rewritten on release. They are lexical PRIORS that over-match
//!    (a '%' in CSS) and under-match; a flag decides nothing user-visible.
//!  R3 action check (kept at release): research-claiming wording on a turn
//!    where NOTHING was retrieved (empty citation map, no successful ledger
//!    action) gets a prepended server-attested check line. The LEDGER
//!    decides, never prose — an attestation about the harness, not a
//!    rewrite of the model's claims.
//!
//! Protections: fenced code blocks and inline code spans are byte-protected;
//! idempotency law: the integrity layer only REMOVES bytes, so released
//! text is safe to persist, replay, and audit again on follow-up turns.
//!
//! MHR-D (brief 2026-11-05) added the NON-DESTRUCTIVE half; the
//! 2026-11-13 brief CLOSED its destructive tail. The loop used to RETRACT
//! a flagged answer (an empty-contentText revise erasing live text) and
//! feed ONE byte-locked "[Harness feedback]" message back into the tool
//! loop. That lifecycle silently deleted and regenerated whole answers on
//! a heuristic flag, and its header claimed the answer text "was held
//! back and NOT released to the human" — the feedback bytes never reached
//! the human at all, so the report was not a truthful account of where
//! the text went. [`diagnose_research_answer`] now exists for SERVER
//! TELEMETRY ONLY (the loop emits tracing::warn!): released text changes
//! only via R1/R3, the model is never lectured, no streamed text is
//! erased, and no regeneration round is bought by a flag. Detector laws
//! pinned by the matrix (`diagnose`/`separation` sections): DATE
//! VALIDITY — an a/b/c numeral triple is a date only if it reads
//! plausibly as m/d/y or d/m/y with a 2-4 digit year ("31/39/40"
//! compiler line numbers are NOT a date); HEDGE LAW — the word
//! "unverified" never bypasses the report; CITATION IDENTITY — a
//! resolvable [S#] proves the reference resolves, NOT that its passage
//! supports the sentence.
//!
//! Cross-language byte-lock: BOTH this module and the TS side read the ONE
//! vendored truth matrix `rust-backend/fixtures/answer-release/matrix.json`
//! (include_str! below ⇔ vitest readFileSync). If either implementation
//! drifts, its own test suite goes red on identical inputs.
//! Known limitation (documented, shared with TS): R3 wording detection is
//! English-phrase-based; R1/R2 are language-agnostic.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;

/// ⇔ TS `SERVER_CHECK_LINE` — byte-locked by the matrix `serverCheckLine`,
/// never by editing either side independently (the em-dash included).
pub const SERVER_CHECK_LINE: &str = "(Server check: no successful web retrieval this turn — the text below is unverified background knowledge, not research.)";

/* ── volatile-fact shapes (digit gate applied per sentence; ⇔ TS) ─────── */

/// TS `(?:\b|(?=[.,;:!?]))` tail: the regex crate has no lookahead; plain
/// `\b` covers the punctuated tail too (word→non-word transition before
/// `.`, `,`, etc. matches), so the shapes stay identical in behavior.
static RE_CURRENCY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)[$€£₹¥]\s?\d|\d[\d.,]*\s?(?:USD|EUR|GBP|INR|dollars?|rupees?|euros?|pounds?)\b",
    )
    .unwrap()
});
static RE_PERCENT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\d[\d.,]*\s?(?:%|percent)").unwrap());
static RE_RATING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(?:rated|rating|score|stars?)\b|\bout of \d").unwrap());
static RE_TEMP: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)°\s?[CF]\b|\b(?:degrees?|celsius|fahrenheit)\b").unwrap());
// Date law (matrix "D", 2026-11-13): an a/b/c numeral triple is a date
// only when the first two fields fit a PLAUSIBLE m/d OR d/m ordering with
// a 2-4 digit year ("31/39/40" compiler line numbers, "13/45/2026"
// ratios — not dates). ⇔ TS RE_DATE stays pattern-equivalent; neither
// half uses lookaround (the regex crate forbids it; the TS mirror does
// not need it).
static RE_DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+\d{4}\b|\b\d{4}-\d{2}-\d{2}\b|\b(?:(?:0?[1-9]|1[0-2])/(?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])/(?:0?[1-9]|1[0-2]))/\d{2,4}\b")
        .unwrap()
});
static RE_COORDS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,2}\.\d{3,}").unwrap());
static RE_PRICEWORD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(?:price|pricing|cost|costs|fee|fees|paid|subscription|priced|fare|ticket)\b|\bstarts at\b")
        .unwrap()
});
static RE_WEATHER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(?:weather|forecast|temperature|rain|sunny|humid|wind)\b").unwrap()
});
static RE_GEOWORD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(?:latitude|longitude|coordinates?|lat|lon)\b").unwrap());

static VOLATILE: LazyLock<Vec<&'static LazyLock<Regex>>> = LazyLock::new(|| {
    vec![
        &RE_CURRENCY,
        &RE_PERCENT,
        &RE_RATING,
        &RE_TEMP,
        &RE_DATE,
        &RE_COORDS,
        &RE_PRICEWORD,
        &RE_WEATHER,
        &RE_GEOWORD,
    ]
});

/* ── research-claiming wording (R3; English-only — see header limitation) ─ */

static RE_RESEARCH_WORDING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)according to (?:my |the |our |these |those )?(?:web )?(?:searches?\b|research\b|sources?\b|findings\b)|\b(?:my |our |the )?search(?:es| results)? (?:show|shows|found|confirm|confirms|indicate|suggest|suggests)\b|\b(?:my |our )?research (?:show|shows|found|confirm|confirms|indicates|suggests)\b|\b(?:the |these )?sources? (?:say|says|show|shows|confirm|indicate)\b")
        .unwrap()
});

static RE_MARKER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[S(\d+)\]").unwrap());
static RE_DOUBLE_SPACE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r" {2,}").unwrap());
static RE_PUNCT_SPACE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r" ([.,;:!?])").unwrap());
fn marker_ids(s: &str) -> Vec<String> {
    RE_MARKER
        .captures_iter(s)
        .map(|c| format!("S{}", &c[1]))
        .collect()
}

/// Audit one research answer against the turn's SERVER-MINTED citations and
/// the ledger's retrieval outcome (⇔ TS `auditResearchAnswer`). Pure and
/// deterministic; idempotent on its own output.
///
/// `retrieved` is computed by the CALLER from server state (citation map /
/// action ledger) — never from model prose.
pub fn audit_research_answer(text: &str, citations: &HashSet<String>, retrieved: bool) -> String {
    let segs = scan_markdown(text);
    let repaired = audit_prose(&segs, citations);
    // R3: the ledger decides, not the prose. Only when the server knows the
    // turn retrieved NOTHING does research-claiming wording get flagged -- and
    // only wording the renderer treats as PROSE, never bytes inside a code
    // sample (F15).
    let no_sources = citations.is_empty() && !retrieved;
    if no_sources
        && RE_RESEARCH_WORDING.is_match(&prose_view(&segs))
        && !repaired.starts_with(SERVER_CHECK_LINE)
    {
        return format!("{SERVER_CHECK_LINE}\n{repaired}");
    }
    repaired
}

/* ── segmentation: fenced blocks and inline code are byte-protected ───── */

fn audit_prose(segs: &[Segment], ids: &HashSet<String>) -> String {
    segs.iter()
        .map(|seg| {
            if seg.verbatim {
                seg.text.clone()
            } else {
                audit_sentences(&seg.text, ids)
            }
        })
        .collect::<String>()
}

/* F15 (2026-11-15 brief): MARKDOWN-AWARE segmentation, byte-equivalent to TS
 * `scanMarkdown` in lib/chat/answer-release.ts (read the long law comment
 * THERE; this comment stays ASCII so the two files cannot drift by encoding).
 * Structural rules only -- never a phrase, token or example list:
 *   fenced code / inline code / indented code / markdown table rows are
 *   VERBATIM, everything else is prose audited sentence by sentence.
 * Reconstruction law: concatenating every segment reproduces the input bytes.
 * The shared matrix pins both sides (`segments` section: verbatim-bytes
 * concatenation per fixture), so a drift in either language goes red. */

#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
struct Segment {
    text: String,
    verbatim: bool,
}

struct FenceRun {
    ch: char,
    len: usize,
    indent: usize,
}

fn fence_run(line: &str) -> Option<FenceRun> {
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0usize;
    while i < chars.len() && i < 4 && (chars[i] == ' ' || chars[i] == '\t') {
        i += 1;
    }
    if i >= chars.len() {
        return None;
    }
    let ch = chars[i];
    if ch != '`' && ch != '~' {
        return None;
    }
    let mut len = 0usize;
    while i + len < chars.len() && chars[i + len] == ch {
        len += 1;
    }
    if len < 3 {
        return None;
    }
    Some(FenceRun { ch, len, indent: i })
}

fn fence_closes(line: &str, open_ch: char, open_len: usize) -> bool {
    match fence_run(line) {
        None => false,
        Some(run) => {
            if run.ch != open_ch || run.len < open_len {
                return false;
            }
            let chars: Vec<char> = line.chars().collect();
            let mut end = run.indent + run.len;
            while end < chars.len() && (chars[end] == ' ' || chars[end] == '\t') {
                end += 1;
            }
            end == chars.len()
        }
    }
}

fn indented_code(line: &str) -> bool {
    line.starts_with("    ") || line.starts_with('\t')
}

fn table_row(line: &str) -> bool {
    let t = line.trim();
    if t.starts_with('|') {
        return true;
    }
    t.matches('|').count() >= 2
}

/// Split one physical line into prose and inline-code segments (a backtick run
/// of length N closes only on another run of EXACTLY N).
fn split_inline_code(line: &str) -> Vec<Segment> {
    let chars: Vec<char> = line.chars().collect();
    let mut out: Vec<Segment> = Vec::new();
    let mut i = 0usize;
    let mut prose_start = 0usize;
    while i < chars.len() {
        if chars[i] != '`' {
            i += 1;
            continue;
        }
        let mut n = 0usize;
        while i + n < chars.len() && chars[i + n] == '`' {
            n += 1;
        }
        let mut j = i + n;
        let mut close: Option<usize> = None;
        while j < chars.len() {
            if chars[j] == '`' {
                let mut m = 0usize;
                while j + m < chars.len() && chars[j + m] == '`' {
                    m += 1;
                }
                if m == n {
                    close = Some(j);
                    break;
                }
                j += m;
            } else {
                j += 1;
            }
        }
        let close = match close {
            None => {
                i += n; // unclosed run: literal backticks, still prose
                continue;
            }
            Some(c) => c,
        };
        if prose_start < i {
            out.push(Segment {
                text: chars[prose_start..i].iter().collect(),
                verbatim: false,
            });
        }
        out.push(Segment {
            text: chars[i..close + n].iter().collect(),
            verbatim: true,
        });
        i = close + n;
        prose_start = i;
    }
    if prose_start < chars.len() {
        out.push(Segment {
            text: chars[prose_start..].iter().collect(),
            verbatim: false,
        });
    }
    out
}

/// The single segmentation truth for BOTH the release audit and diagnosis.
fn scan_markdown(text: &str) -> Vec<Segment> {
    let mut out: Vec<Segment> = Vec::new();
    let mut fence: Option<(char, usize)> = None;
    let mut prev_blank = true; // start of the answer is a block boundary
    let mut prev_code = false;

    let mut lines: Vec<(String, String)> = Vec::new();
    let mut cur = String::new();
    for ch in text.chars() {
        if ch == '\n' {
            lines.push((std::mem::take(&mut cur), "\n".to_string()));
        } else {
            cur.push(ch);
        }
    }
    if !cur.is_empty() {
        lines.push((cur, String::new()));
    }

    for (content, nl) in lines {
        let whole = format!("{content}{nl}");
        if let Some((ch, len)) = fence {
            out.push(Segment {
                text: whole,
                verbatim: true,
            });
            if fence_closes(&content, ch, len) {
                fence = None;
            }
            prev_blank = false;
            continue;
        }
        if let Some(run) = fence_run(&content) {
            fence = Some((run.ch, run.len));
            out.push(Segment {
                text: whole,
                verbatim: true,
            });
            prev_blank = false;
            continue;
        }
        if content.trim().is_empty() {
            out.push(Segment {
                text: whole,
                verbatim: false,
            });
            prev_blank = true;
            continue;
        }
        if indented_code(&content) && (prev_blank || prev_code) {
            out.push(Segment {
                text: whole,
                verbatim: true,
            });
            prev_code = true;
            prev_blank = false;
            continue;
        }
        prev_code = false;
        if table_row(&content) {
            out.push(Segment {
                text: whole,
                verbatim: true,
            });
            prev_blank = false;
            continue;
        }
        out.extend(split_inline_code(&content));
        if !nl.is_empty() {
            out.push(Segment {
                text: nl.clone(),
                verbatim: false,
            });
        }
        prev_blank = false;
    }
    out
}

/// What the model actually CLAIMED: every verbatim block collapses to a line
/// boundary, so a claim is never assembled ACROSS code or table data.
fn prose_view(segs: &[Segment]) -> String {
    segs.iter()
        .map(|seg| {
            if seg.verbatim {
                "\n".to_string()
            } else {
                seg.text.clone()
            }
        })
        .collect::<Vec<String>>()
        .concat()
}

/// Split prose into lines, then sentences; audit each sentence. Newlines are
/// hard sentence boundaries (markdown lists must not merge lines and lose
/// the citation check — the WS06 matrix pins this). Separators are kept as
/// list elements at odd indices so every byte survives the rejoin
/// (⇔ the TS captured-group splits).
fn audit_sentences(prose: &str, ids: &HashSet<String>) -> String {
    let mut lines: Vec<String> = Vec::new();
    for (idx, part) in prose.split('\n').enumerate() {
        if idx > 0 {
            lines.push("\n".to_string());
        }
        lines.push(part.to_string());
    }
    for i in (0..lines.len()).step_by(2) {
        let mut pieces = split_sentences(&lines[i]);
        for j in (0..pieces.len()).step_by(2) {
            pieces[j] = audit_sentence(&pieces[j], ids);
        }
        lines[i] = pieces.concat();
    }
    lines.concat()
}

/// ⇔ TS `split(/((?<=[.!?])\s+)/)`: a boundary is a run of whitespace that
/// directly follows [.!?]; pieces alternate sentence / separator (odd =
/// separator), so `pieces.concat()` reproduces the input byte-for-byte.
fn split_sentences(s: &str) -> Vec<String> {
    let chars: Vec<char> = s.chars().collect();
    let mut out: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut i = 0usize;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() && matches!(cur.chars().next_back(), Some('.' | '!' | '?')) {
            out.push(std::mem::take(&mut cur));
            let start = i;
            while i < chars.len() && chars[i].is_whitespace() {
                i += 1;
            }
            out.push(chars[start..i].iter().collect());
            continue;
        }
        cur.push(c);
        i += 1;
    }
    out.push(cur);
    out
}

/// MHR-F (WS26): INTEGRITY ONLY (⇔ TS `auditSentence`). A marker that
/// resolves to a minted source is left byte-intact (never removed, however
/// the sentence reads); a marker that resolves to NOTHING is a broken
/// reference and its bytes are stripped. Nothing else on the sentence
/// changes — semantic support is the model's job (the harness's diagnosis
/// of it is log telemetry only), and volatile-claim qualification is
/// exactly the semantic patching the harness may not do.
fn audit_sentence(sentence: &str, ids: &HashSet<String>) -> String {
    if sentence.is_empty() || !sentence.chars().any(|c| !c.is_whitespace()) {
        return sentence.to_string();
    }
    let marker_ids = marker_ids(sentence);
    if marker_ids.is_empty() {
        return sentence.to_string(); // no references — nothing the integrity layer owns
    }
    let invalid = marker_ids.iter().any(|id| !ids.contains(id));
    if !invalid {
        return sentence.to_string(); // every reference resolves — release verbatim
    }
    let mut out = RE_MARKER
        .replace_all(sentence, |caps: &regex::Captures| {
            if ids.contains(&format!("S{}", &caps[1])) {
                caps[0].to_string()
            } else {
                String::new()
            }
        })
        .to_string();
    // Residue cleanup only where a marker was removed.
    out = RE_DOUBLE_SPACE.replace_all(&out, " ").to_string();
    out = RE_PUNCT_SPACE.replace_all(&out, "$1").to_string();
    out
}

/* ══ Answer diagnosis (MHR-D; telemetry-only since 2026-11-13) ════════
 * The loop may not "repair" the model's words into semantic correctness —
 * that is the model's job. The harness's job is to OBSERVE the ACTUAL
 * server state truthfully: which markers don't resolve, which sentences
 * resolve to NO minted source, whether "research" wording is backed by
 * retrieval at all. The diagnosis rides the SERVER LOG ONLY (the loop
 * emits tracing::warn!) — never a model-facing message, never the user's
 * history, titles or exports.
 * ⇔ TS diagnoseResearchAnswer / answerIssues in lib/chat/answer-release.ts.
 */

#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
pub struct Diagnosis {
    pub unresolved: Vec<String>,
    pub available: Vec<String>,
    pub unsupported: Vec<String>,
    #[serde(rename = "claimsResearch")]
    pub claims_research: bool,
}

fn num_suffix(id: &str) -> u64 {
    id.get(1..).and_then(|s| s.parse().ok()).unwrap_or(u64::MAX)
}

pub fn diagnose_research_answer(text: &str, ids: &HashSet<String>, retrieved: bool) -> Diagnosis {
    let mut unresolved: Vec<String> = Vec::new();
    let mut unsupported: Vec<String> = Vec::new();
    for sentence in diagnose_prose(text) {
        let marker_ids = marker_ids(&sentence);
        for m in &marker_ids {
            if !ids.contains(m) && !unresolved.contains(m) {
                unresolved.push(m.clone()); // dedup; sorted numerically below
            }
        }
        if marker_ids.is_empty() && !sentence.bytes().any(|b| b.is_ascii_digit()) {
            continue;
        }
        // CITATION IDENTITY law (re-commented 2026-11-13): a resolvable
        // [S#] proves the REFERENCE resolves — NOT that its passage
        // SUPPORTS the sentence. A sentence with at least one resolving
        // marker is skipped because the harness owns no claim-evidence
        // matcher: that is the documented identity-vs-support LIMITATION,
        // not a support verdict. A dangling extra marker is still
        // reported under `unresolved`.
        if marker_ids.iter().any(|id| ids.contains(id)) {
            continue;
        }
        let misattributed = marker_ids.iter().any(|id| !ids.contains(id));
        let digit = sentence.bytes().any(|b| b.is_ascii_digit());
        let volatile = digit && VOLATILE.iter().any(|re| re.is_match(&sentence));
        // HEDGE law (2026-11-13): no hedge word — not even "unverified" —
        // bypasses the report. The flag is log-only, so false positives
        // decide nothing.
        if misattributed || volatile {
            unsupported.push(sentence); // VERBATIM — report, never rewrite
        }
    }
    unresolved.sort_by_key(|id| num_suffix(id));
    let mut available: Vec<String> = ids.iter().cloned().collect();
    available.sort_by_key(|id| num_suffix(id));
    Diagnosis {
        unresolved,
        available,
        unsupported,
        claims_research: ids.is_empty()
            && !retrieved
            && RE_RESEARCH_WORDING.is_match(&prose_view(&scan_markdown(text))),
    }
}

/// Same segmentation law as the audit: fenced blocks and inline code
/// contribute NOTHING — no markers, no sentences from code bytes. Only the
/// prose units are COLLECTED (never rejoined — diagnosis rewrites nothing).
fn diagnose_prose(text: &str) -> Vec<String> {
    // Same segmentation law as the audit: fenced code, inline code,
    // indented code and table rows contribute NOTHING -- no markers, no
    // sentences from those bytes (F15).
    let mut out: Vec<String> = Vec::new();
    for seg in scan_markdown(text) {
        if !seg.verbatim {
            out.extend(sentences_of(&seg.text));
        }
    }
    out
}

/// Lines, then sentences (same splits as audit_sentences/split_sentences),
/// non-blank units only.
fn sentences_of(prose: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in prose.split('\n') {
        let pieces = split_sentences(line);
        for i in (0..pieces.len()).step_by(2) {
            if !pieces[i].is_empty() && pieces[i].chars().any(|c| !c.is_whitespace()) {
                out.push(pieces[i].clone());
            }
        }
    }
    out
}

pub fn answer_issues(d: &Diagnosis) -> bool {
    !d.unresolved.is_empty() || !d.unsupported.is_empty() || d.claims_research
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The ONE vendored truth matrix — the same bytes the TS suite reads
    /// (`__tests__/chat/answer-release.test.ts`). Cross-language drift in
    /// either direction goes red here with identical inputs.
    const MATRIX_JSON: &str = include_str!("../../../../fixtures/answer-release/matrix.json");

    struct Case {
        name: String,
        text: String,
        citations: HashSet<String>,
        retrieved: bool,
        expected: String,
    }

    fn matrix() -> (String, Vec<Case>) {
        let v: serde_json::Value = serde_json::from_str(MATRIX_JSON).expect("matrix.json parses");
        let line = v["serverCheckLine"]
            .as_str()
            .expect("serverCheckLine")
            .to_string();
        let cases = v["cases"]
            .as_array()
            .expect("cases array")
            .iter()
            .map(|c| Case {
                name: c["name"].as_str().unwrap_or("").to_string(),
                text: c["text"].as_str().unwrap_or("").to_string(),
                citations: c["citations"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|s| s.as_str().unwrap().to_string())
                    .collect::<Vec<_>>()
                    .into_iter()
                    .collect(),
                retrieved: c["retrieved"].as_bool().unwrap(),
                expected: c["expected"].as_str().unwrap().to_string(),
            })
            .collect();
        (line, cases)
    }

    #[test]
    fn matrix_is_present_and_the_server_check_line_is_byte_locked() {
        let (line, cases) = matrix();
        assert!(cases.len() >= 24, "the matrix must stay non-trivial");
        assert_eq!(SERVER_CHECK_LINE, line.as_str());
    }

    #[test]
    fn every_matrix_case_repairs_identically_to_ts() {
        let (_line, cases) = matrix();
        for c in &cases {
            let got = audit_research_answer(&c.text, &c.citations, c.retrieved);
            assert_eq!(got, c.expected, "matrix case: {}", c.name);
        }
    }

    #[test]
    fn the_audit_is_idempotent_released_text_never_accumulates_qualifiers() {
        let (_line, cases) = matrix();
        for c in &cases {
            let once = audit_research_answer(&c.text, &c.citations, c.retrieved);
            let twice = audit_research_answer(&once, &c.citations, c.retrieved);
            assert_eq!(twice, once, "idempotency broken on case: {}", c.name);
        }
    }

    #[test]
    fn the_server_check_line_appears_at_most_once_and_only_at_the_start() {
        let mut out = audit_research_answer(
            "According to my searches, X leads. As my research shows, X is the best.",
            &HashSet::new(),
            false,
        );
        assert_eq!(out.matches(SERVER_CHECK_LINE).count(), 1);
        assert!(out.starts_with(&format!("{SERVER_CHECK_LINE}\n")));
        // Second audit pass keeps it singular (idempotency guard).
        out = audit_research_answer(&out, &HashSet::new(), false);
        assert_eq!(out.matches(SERVER_CHECK_LINE).count(), 1);
    }

    /* F15 (2026-11-15 brief): the segmentation lock. The SAME matrix section
     * drives the TS suite (`__tests__/chat/answer-release.test.ts`), so the
     * two `scan_markdown` / `scanMarkdown` implementations cannot drift:
     *   1. RECONSTRUCTION - concatenating every segment reproduces the input.
     *   2. VERBATIM BYTES - the verbatim-classified segments (fenced code,
     *      inline code, indented code, table rows) concatenate to exactly the
     *      hand-computed expected string in the fixture.
     * Expectations are hand-derived markdown structure, never recorded output.
     */
    #[derive(serde::Deserialize)]
    struct SegCase {
        name: String,
        text: String,
        verbatim: String,
    }

    fn segment_cases() -> Vec<SegCase> {
        let v: serde_json::Value = serde_json::from_str(MATRIX_JSON).expect("matrix.json parses");
        serde_json::from_value(v["segments"]["cases"].clone()).expect("matrix segments cases array")
    }

    #[test]
    fn segmentation_reconstructs_input_and_pins_verbatim_bytes() {
        let cases: Vec<SegCase> = segment_cases();
        assert!(
            cases.len() >= 8,
            "the segmentation matrix must stay non-trivial"
        );
        for c in &cases {
            let segs = scan_markdown(&c.text);
            let joined: String = segs.iter().map(|s| s.text.as_str()).collect();
            assert_eq!(
                joined, c.text,
                "reconstruction law on segment case: {}",
                c.name
            );
            let verb: String = segs
                .iter()
                .filter(|s| s.verbatim)
                .map(|s| s.text.as_str())
                .collect();
            assert_eq!(
                verb, c.verbatim,
                "verbatim bytes on segment case: {}",
                c.name
            );
        }
    }

    #[test]
    fn positive_control_a_fabricated_invalid_citation_cannot_pass() {
        let ids: HashSet<String> = ["S1".to_string()].into_iter().collect();
        assert_eq!(
            audit_research_answer("Boreal costs $99 [S1].", &ids, true),
            "Boreal costs $99 [S1]."
        );
        // MHR-F: the broken REFERENCE is stripped (integrity); the words
        // are never qualified (semantics is the model's job; the harness
        // only logs its diagnosis).
        assert_eq!(
            audit_research_answer("Boreal costs $99 [S9].", &ids, true),
            "Boreal costs $99."
        );
    }

    #[test]
    fn no_retrieval_and_no_citation_map_only_research_wording_is_flagged() {
        assert_eq!(
            audit_research_answer("The weather is nice.", &HashSet::new(), false),
            "The weather is nice."
        );
    }

    /* ── The vendored `diagnose` cases (matrix v4) ════════════════════
     * Same matrix, same fictional entities — diagnosis byte-parity with
     * TS `__tests__/chat/answer-release.test.ts`. The diagnosis is
     * telemetry: it reports SERVER state; it is never rendered to the
     * human and never sent to the model (2026-11-13 feedback law).
     */

    struct MhrCase {
        name: String,
        text: String,
        citations: HashSet<String>,
        retrieved: bool,
        expected: Diagnosis,
    }

    fn mhr_matrix() -> Vec<MhrCase> {
        let v: serde_json::Value = serde_json::from_str(MATRIX_JSON).expect("matrix.json parses");
        v["diagnose"]["cases"]
            .as_array()
            .expect("diagnose.cases array")
            .iter()
            .map(|c| MhrCase {
                name: c["name"].as_str().unwrap_or("").to_string(),
                text: c["text"].as_str().unwrap_or("").to_string(),
                citations: c["citations"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|s| s.as_str().unwrap().to_string())
                    .collect(),
                retrieved: c["retrieved"].as_bool().unwrap(),
                expected: serde_json::from_value(c["expected"].clone())
                    .expect("expected matches Diagnosis shape"),
            })
            .collect()
    }

    #[test]
    fn the_mhrd_matrix_section_is_present() {
        let cases = mhr_matrix();
        assert!(cases.len() >= 13, "diagnose must vend ≥13 cases");
    }

    #[test]
    fn every_mhrd_case_diagnoses_identically_to_ts() {
        for c in &mhr_matrix() {
            let d = diagnose_research_answer(&c.text, &c.citations, c.retrieved);
            assert_eq!(d, c.expected, "diagnose case: {}", c.name);
        }
    }

    #[test]
    fn mhrd_diagnosis_is_non_destructive_a_clean_answer_stays_silent() {
        // The report quotes VERBATIM — never the retired "(unverified)"
        // rewrite (MHR-F) — and a clean fully-cited answer fires
        // nothing at all (the warn line must not haunt good answers).
        let ids: HashSet<String> = ["S1".to_string()].into_iter().collect();
        let d = diagnose_research_answer("Boreal costs $99 [S9] per seat.", &ids, true);
        assert_eq!(
            d.unsupported,
            vec!["Boreal costs $99 [S9] per seat.".to_string()]
        );
        assert!(!d.unsupported[0].contains("(unverified)"));
        assert_eq!(d.unresolved, vec!["S9".to_string()]);

        let clean = diagnose_research_answer("Boreal costs $99 [S1] per seat.", &ids, true);
        assert!(!answer_issues(&clean));
    }

    /* ── MHR-F (WS26, 2026-11-06): integrity/semantics separation ══════
     * Same matrix as the TS "MHR-F" describes: the release audit enforces
     * CITATION INTEGRITY only (a [S#] marker resolving to no minted source
     * is stripped; semantics are NEVER rewritten; a minted citation is
     * never removed), while the diagnosis reports the full semantic state
     * byte-exactly as internal telemetry (the `diagnose` half of the
     * matrix; the 2026-11-13 brief deleted the feedback contract).
     */

    struct FReleaseCase {
        name: String,
        text: String,
        citations: HashSet<String>,
        retrieved: bool,
        expected: String,
    }

    struct FSepCase {
        name: String,
        text: String,
        citations: HashSet<String>,
        retrieved: bool,
        expected_release: String,
        expected_diagnosis: Diagnosis,
    }

    fn cited(c: &serde_json::Value) -> HashSet<String> {
        c["citations"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s.as_str().unwrap().to_string())
            .collect()
    }

    fn mhrf_release_matrix() -> Vec<FReleaseCase> {
        let v: serde_json::Value = serde_json::from_str(MATRIX_JSON).expect("matrix.json parses");
        v["separation"]["releaseCases"]
            .as_array()
            .expect("separation.releaseCases array")
            .iter()
            .map(|c| FReleaseCase {
                name: c["name"].as_str().unwrap_or("").to_string(),
                text: c["text"].as_str().unwrap_or("").to_string(),
                citations: cited(c),
                retrieved: c["retrieved"].as_bool().unwrap(),
                expected: c["expected"].as_str().unwrap().to_string(),
            })
            .collect()
    }

    fn mhrf_sep_matrix() -> Vec<FSepCase> {
        let v: serde_json::Value = serde_json::from_str(MATRIX_JSON).expect("matrix.json parses");
        v["separation"]["separationCases"]
            .as_array()
            .expect("separation.separationCases array")
            .iter()
            .map(|c| FSepCase {
                name: c["name"].as_str().unwrap_or("").to_string(),
                text: c["text"].as_str().unwrap_or("").to_string(),
                citations: cited(c),
                retrieved: c["retrieved"].as_bool().unwrap(),
                expected_release: c["expectedRelease"].as_str().unwrap().to_string(),
                expected_diagnosis: serde_json::from_value(c["expectedDiagnosis"].clone())
                    .expect("expectedDiagnosis matches Diagnosis shape"),
            })
            .collect()
    }

    #[test]
    fn the_mhrf_matrix_section_is_present() {
        let r = mhrf_release_matrix();
        assert!(r.len() >= 5, "separation must vend ≥5 releaseCases");
        let s = mhrf_sep_matrix();
        assert!(s.len() >= 5, "separation must vend ≥5 separationCases");
    }

    #[test]
    fn every_mhrf_release_case_releases_integrity_only() {
        for c in &mhrf_release_matrix() {
            let got = audit_research_answer(&c.text, &c.citations, c.retrieved);
            assert_eq!(got, c.expected, "mhrF release case: {}", c.name);
            let twice = audit_research_answer(&got, &c.citations, c.retrieved);
            assert_eq!(twice, got, "idempotency broken on mhrF case: {}", c.name);
        }
    }

    #[test]
    fn every_mhrf_separation_case_releases_integrity_and_reports_semantics() {
        for c in &mhrf_sep_matrix() {
            assert_eq!(
                audit_research_answer(&c.text, &c.citations, c.retrieved),
                c.expected_release,
                "mhrF separation release on case: {}",
                c.name
            );
            let d = diagnose_research_answer(&c.text, &c.citations, c.retrieved);
            assert_eq!(
                d, c.expected_diagnosis,
                "mhrF separation diagnosis on case: {}",
                c.name
            );
        }
    }

    #[test]
    fn mhrf_never_removes_a_minted_citation() {
        // Anti-silent-removal law: every resolvable [S#] stays byte-intact
        // even when an adjacent marker in the same sentence is fabricated.
        let ids: HashSet<String> = ["S1".to_string(), "S2".to_string()].into_iter().collect();
        let out = audit_research_answer("Mixed [S1] real and [S9] fake in one [S2].", &ids, true);
        assert!(out.contains("[S1]") && out.contains("[S2]"));
        assert!(!out.contains("[S9]"));
    }
}
