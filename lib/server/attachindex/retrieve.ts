import { bm25Scores, tokenize } from "./bm25";
import { fmtStamp } from "./format";
import type { RoutedQuery } from "./router";
import type { IndexChunk, LoadedIndex } from "./types";
import { assessVectors, comparableWith } from "./vectors";

const BUDGET = Number(process.env.ATTACH_RETRIEVE_CHARS ?? 24000);
const TOP_K = Number(process.env.ATTACH_TOP_K ?? 8);
const RRF_K = 60;

export interface Evidence {
  /** Formatted passages, chronological, each with a [HH:MM:SS] header when timed. */
  text: string;
  chunkIdxs: number[];
  truncated: boolean;
  /**
   * I20: how many ranked candidates this turn's budget (or the demote list)
   * left unserved. The turn layer turns that number into an honest marker
   * instead of letting "more exists, count unknown" stand.
   */
  dropped: number;
  /**
   * F09b/F14: what actually ranked this evidence. "lexical_only" means the
   * stored embeddings were unusable (no stamp match, ragged dimensions, no
   * vectors), so the turn can say so instead of implying semantic retrieval
   * ran. Never inferred from a guess — read off the index's own assessment.
   */
  vectorMode: "hybrid" | "lexical_only";
  vectorReason?: string;
}

/**
 * D-058 (F28) / D-068: this record says what determined the evidence order, so
 * the turn prints it instead of implying a neural ranker ran when it did not.
 * 2026-12-10: the Python `rerank` capability and its Rust job route
 * (`POST /api/ruke/ml/job`) were removed with the media backend, so no engine
 * scores candidates any more — the fused order stands and `reason` says so.
 * The Rust turn owner (`rust-backend/crates/ruke-attach/src/turn.rs`) mirrors
 * the `[ranking: ...]` line byte-for-byte, so `RERANK_NO_ROUTE_REASON` lives
 * here, runtime-neutral, naming the owner's own route.
 */
export interface RerankReport {
  /**
   * What determined the order this turn. `rrf_only` means the fused order
   * stands; `structural_selection` means the source's own structure ordered
   * it (time range, spine block). There is no `neural` mode any more — no
   * rerank engine is deployed.
   */
  mode: "not_attempted" | "structural_selection" | "rrf_only";
  candidates: number;
  scored: number;
  unscored: number;
  changed: number;
  reason?: string;
}

/**
 * D-068: the honest reason a turn reports when THIS retrieval owner has no
 * route to a neural reranker at all. Byte-identical to `NO_RERANK_ROUTE` in
 * `rust-backend/crates/ruke-attach/src/turn.rs`.
 */
export const RERANK_NO_ROUTE_REASON =
  "this retrieval owner has no neural rerank route in this deployment";

export interface RankedEvidence extends Evidence {
  rerank: RerankReport;
}

/**
 * F09b: a partial dot product over the SHORTER of two vectors is not a
 * similarity — it is a truncated projection of two unrelated bases, and it
 * silently ranks evidence. Mismatched lengths contribute nothing instead.
 */
function dot(a: number[], b: number[]): number {
  if (a.length !== b.length) return Number.NEGATIVE_INFINITY;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function header(c: IndexChunk): string {
  return c.startSec == null ? "" : `[${fmtStamp(c.startSec)} - ${fmtStamp(c.endSec ?? c.startSec)}]`;
}

/** Fuse two ranked id lists into Reciprocal Rank Fusion scores. */
function rrfFuse(lists: number[][]): Map<number, number> {
  const out = new Map<number, number>();
  for (const list of lists) {
    for (let rank = 0; rank < list.length; rank++) {
      const id = list[rank];
      out.set(id, (out.get(id) ?? 0) + 1 / (RRF_K + rank + 1));
    }
  }
  return out;
}

/**
 * Pack chunk ids by descending priority within the char budget, then emit
 * them chronologically so the model reads the course in order.
 *
 * I20: ids in `demote` (passages an earlier turn already served for this
 * attachment) are held back so a follow-up turn sees FRESH passages instead
 * of the same top hits. They are only used when nothing else was picked at
 * all — an honest repeat beats an empty answer. Every unserved candidate is
 * counted in `dropped` for the turn's honest marker.
 *
 * F153: `lexical` (this query's BM25 per chunk, entries > 0 only) rescues a
 * demoted chunk ONLY on a strict lexical edge: its BM25 beats EVERY fresh
 * candidate's. Rotation of equal-standing filler (the I20 pins: one shared
 * word, identical BM25) stays intact; the capped-transcript tail — BM25 26.2
 * against fresh passages scoring 0 — is never concealed from the follow-up
 * asking its own exact words.
 */
function pack(
  index: LoadedIndex,
  priority: Map<number, number>,
  budget: number,
  demote?: number[],
  vectors?: { mode: "hybrid" | "lexical_only"; reason?: string },
  lexical?: Map<number, number>,
): Evidence {
  const chunks = index.chunks;
  const ordered = [...priority.entries()]
    .filter(([i]) => i >= 0 && i < chunks.length)
    .sort((a, b) => b[1] - a[1]);

  // F153: the ledger law is ROTATION of filler, never concealment of the asked
  // words. A demoted chunk is protected only when it carries a STRICT lexical
  // edge — its BM25 for THIS query beats every fresh candidate's. Under equal
  // lexical standing the ledger keeps rotating (the I20 law); a follow-up
  // asking the exact words of an already-shown chunk gets it back (the tail
  // fact of a capped transcript had been demoted away as a prior turn's
  // cosine-luck filler — unreachable).
  const base = demote?.length ? new Set(demote) : null;
  let demoteSet = base;
  if (base && lexical && lexical.size) {
    let freshMax = 0;
    for (const [i] of ordered) if (!base.has(i)) freshMax = Math.max(freshMax, lexical.get(i) ?? 0);
    demoteSet = new Set([...base].filter(i => (lexical.get(i) ?? 0) <= freshMax));
  }
  const fresh = demoteSet ? ordered.filter(([i]) => !demoteSet.has(i)) : ordered;
  const held = demoteSet ? ordered.filter(([i]) => demoteSet.has(i)) : [];

  const picked: number[] = [];
  let used = 0;
  let truncated = false;
  const fill = (list: Array<[number, number]>) => {
    for (const [i] of list) {
      const c = chunks[i];
      const h = header(c);
      const cost = c.text.length + (h ? h.length + 1 : 0) + (picked.length ? 2 : 0);
      if (used + cost > budget) {
        truncated = true;
        continue; // keep scanning — a smaller chunk may still fit
      }
      picked.push(i);
      used += cost;
    }
  };
  fill(fresh);
  if (!picked.length) fill(held);

  const dropped = ordered.length - picked.length;
  picked.sort((a, b) => a - b);

  const text = picked
    .map(i => {
      const c = chunks[i];
      const h = header(c);
      return h ? `${h}\n${c.text}` : c.text;
    })
    .join("\n\n");
  return {
    text,
    chunkIdxs: picked,
    truncated,
    dropped,
    vectorMode: vectors?.mode ?? "lexical_only",
    vectorReason: vectors?.reason,
  };
}

export interface RetrieveOpts extends RoutedQuery {
  /** Inclusive chunk range override (sequential mode via a spine block). */
  range?: { from: number; to: number };
  /** Chunk ids already shown to this conversation this turn (I20 demote). */
  demote?: number[];
  /** Char budget override; defaults to ATTACH_RETRIEVE_CHARS (I05 turn budget). */
  budget?: number;
}

/**
 * A ranked candidate field, before any budget is applied. Split out of
 * `retrieveEvidence` so the synchronous byte-exact path stays byte-exact.
 *
 * `rankable` is the structural guard: a time-range or spine-range selection is
 * ordered by the source's own structure (chronological reading order), not by
 * relevance, so reordering it by "similarity" would be wrong. Those selections
 * report `rankable: false` and are never handed to a ranker.
 */
export interface Ranked {
  priority: Map<number, number>;
  vectors: { mode: "hybrid" | "lexical_only"; reason?: string };
  rankable: boolean;
  unrankableReason?: string;
  /**
   * F153: BM25 score of THIS query per chunk (only entries > 0), from the
   * hybrid channel. The shown ledger rotates FILLER passages across
   * follow-ups; it must never demote a chunk with a STRICT lexical edge —
   * a demoted chunk whose BM25 beats every fresh candidate's. The tail fact
   * of a capped transcript had been served as a previous turn's cosine-luck
   * filler, and the follow-up asking its own exact words (BM25 26.2 against
   * fresh passages scoring 0) had it demoted away — unreachable. Uniform
   * lexical fields (every chunk scoring the same) keep rotating. Only the
   * hybrid branch populates this; structural (time/sequential) fields never
   * participate in demote, so they stay chronological.
   */
  lexicalHits?: Map<number, number>;
}

export function rankCandidates(
  index: LoadedIndex,
  query: string,
  queryVec: number[],
  opts: RetrieveOpts,
): Ranked {
  const chunks = index.chunks;
  // F09b: the index decides whether its own vectors may be scored at all.
  // An unstamped legacy index is assessed from the shapes actually stored.
  const assess = index.vectors ?? assessVectors(index.meta, chunks);

  if (opts.mode === "sequential" && opts.range) {
    const priority = new Map<number, number>();
    for (let i = opts.range.from; i <= opts.range.to && i < chunks.length; i++) {
      if (i >= 0) priority.set(i, 1);
    }
    return {
      priority,
      vectors: assess,
      rankable: false,
      unrankableReason: "this turn selected a spine range, so the order is reading order, not relevance",
    };
  }

  // F07: comparative asks carry SEPARATE cue windows. Matching each chunk
  // against every window (once) keeps the selection anchored to the cues
  // themselves instead of to everything in between them; insertion order is
  // still chronological, exactly like the single-window branch below.
  if (opts.mode === "time_range" && opts.windows?.length) {
    const priority = new Map<number, number>();
    for (const c of chunks) {
      if (c.startSec == null) continue;
      for (const w of opts.windows) {
        if ((c.endSec ?? c.startSec) >= w.fromSec && c.startSec <= w.toSec) {
          priority.set(c.i, 1);
          break;
        }
      }
    }
    return {
      priority,
      vectors: assess,
      rankable: false,
      unrankableReason: "this turn selected explicit time windows, so the order is the timeline",
    };
  }

  if (opts.mode === "time_range" && opts.fromSec != null) {
    const to = opts.toSec ?? opts.fromSec + 300;
    const priority = new Map<number, number>();
    for (const c of chunks) {
      if (c.startSec == null) continue;
      if ((c.endSec ?? c.startSec) >= opts.fromSec && c.startSec <= to) priority.set(c.i, 1);
    }
    return {
      priority,
      vectors: assess,
      rankable: false,
      unrankableReason: "this turn selected an explicit time range, so the order is the timeline",
    };
  }

  // Hybrid: vector + BM25 fused with RRF.
  const cos = chunks.map(c => dot(queryVec, c.vec ?? []));
  const bm = bm25Scores(query, chunks.map(c => tokenize(c.text)));
  const ids = chunks.map(c => c.i);
  // I20: an exhaustive sweep considers EVERY chunk, not the head of each
  // channel — the budget (not a 20-candidate lens) is what caps the output.
  const cap = opts.mode === "exhaustive" ? ids.length : 20;
  // I21: an unavailable embedder leaves queryVec empty, and an all-zero
  // cosine channel would vote arbitrary chunk order into the fusion. With
  // no vector there is no cosine channel: BM25 ranks on its own.
  // F09b: the same honest rule covers an index whose stored vectors cannot be
  // compared with this query vector (ragged, untagged or from another model).
  const scored =
    queryVec.length > 0 &&
    chunks.some(c => (c.vec?.length ?? 0) === queryVec.length) &&
    comparableWith({ ...assess, mode: "hybrid" as const }, queryVec);
  const hasVec = assess.mode === "hybrid" && scored;
  // Only comparable chunks enter the cosine channel; a NEGATIVE_INFINITY from a
  // length mismatch must never reach the comparator (NaN order == arbitrary).
  const comparable = ids.filter((_, pos) => Number.isFinite(cos[pos]));
  const byCos = hasVec ? [...comparable].sort((a, b) => cos[b] - cos[a]).slice(0, cap) : [];
  const byBm = [...ids]
    .sort((a, b) => bm[b] - bm[a])
    .filter(i => bm[i] > 0)
    .slice(0, cap);

  const fused = rrfFuse(hasVec ? [byCos, byBm] : [byBm]);
  const vectorMode: "hybrid" | "lexical_only" = hasVec ? "hybrid" : "lexical_only";
  const vectorReason = hasVec
    ? undefined
    : assess.mode === "hybrid"
      ? queryVec.length === 0
        ? "no query embedding available"
        : "query vector could not be compared with the stored vectors"
      : assess.reason;
  // F153: a perfect RRF tie must not be decided by channel insertion order.
  // In a homogeneous filler sea the cosine channel's top slot is luck: a
  // chunk carrying NONE of the query's words (bm 0) tied with the ONE chunk
  // containing the question's exact words (each a 1/(RRF_K+0) single vote),
  // and the insertion order put the luck first — TOP_K then dropped the
  // exact match, making the tail fact unreachable. Ties break toward
  // literal overlap, then cosine. Asks with no lexical hits (byBm empty)
  // keep the pure semantic order unchanged.
  let seeds = [...fused.entries()].sort(
    (a, b) => b[1] - a[1] || bm[b[0]] - bm[a[0]] || cos[b[0]] - cos[a[0]],
  );
  if (opts.mode !== "exhaustive") seeds = seeds.slice(0, TOP_K);

  const priority = new Map<number, number>();
  for (const [i, s] of seeds) {
    priority.set(i, Math.max(priority.get(i) ?? 0, s));
    if (opts.mode === "point_qa") {
      // Neighbor expansion so a passage is never cut mid-thought; neighbors
      // rank below their seed so budget pressure drops them first.
      for (const nb of [i - 1, i + 1]) {
        if (nb >= 0 && nb < chunks.length && !priority.has(nb)) priority.set(nb, s * 0.5);
      }
    }
  }
  const lexicalHits = new Map<number, number>();
  for (const i of ids) if (bm[i] > 0) lexicalHits.set(i, bm[i]);
  return {
    priority,
    vectors: { mode: vectorMode, reason: vectorReason },
    rankable: true,
    lexicalHits,
  };
}

export function evidenceFromRanked(index: LoadedIndex, ranked: Ranked, opts: RetrieveOpts): Evidence {
  return pack(
    index,
    ranked.priority,
    opts.budget ?? BUDGET,
    opts.demote,
    ranked.vectors,
    ranked.lexicalHits,
  );
}

/**
 * Hybrid retrieval over a loaded index. `queryVec` is embedded by the caller
 * (keeps this function pure/synchronous for tests). Modes:
 *  - point_qa:   cosine top-20 + BM25 top-20 -> RRF -> top-K seeds -> ±1 neighbors
 *  - exhaustive: same fusion, no top-K cutoff (budget caps output instead)
 *  - time_range: chunks overlapping [fromSec, toSec] (or any of `windows`), chronological
 *  - sequential: chunks in `range`, chronological
 *
 * This is the SYNCHRONOUS owner: it is what the Rust mirror and the byte-exact
 * fixtures compare against. The `rerank` record states, honestly, that the
 * fused order stands because no neural rerank engine is deployed (or that the
 * source's own structure ordered this selection).
 */
export function retrieveEvidence(
  index: LoadedIndex,
  query: string,
  queryVec: number[],
  opts: RetrieveOpts,
): RankedEvidence {
  const ranked = rankCandidates(index, query, queryVec, opts);
  const rerank: RerankReport = ranked.rankable
    ? {
        mode: "not_attempted",
        candidates: ranked.priority.size,
        scored: 0,
        unscored: ranked.priority.size,
        changed: 0,
        reason: RERANK_NO_ROUTE_REASON,
      }
    : {
        mode: "structural_selection",
        candidates: 0,
        scored: 0,
        unscored: 0,
        changed: 0,
        reason: ranked.unrankableReason,
      };
  return { ...evidenceFromRanked(index, ranked, opts), rerank };
}
