/**
 * Domain model for the whole app.
 *
 * Nothing in here imports React or Next — these types are shared by the UI,
 * the local Qwen client, the streaming parser, the tool layer and persistence.
 */

import type { FileCategory } from "./files/extensions";
import type { RendererMode } from "./decision/types";
// P5 rich-result transport (addendum §2/§57): type-only references keep the
// contract-manifest ledger flat (contractParse nests ONLY inline `{` types).
import type { PresentationPlan } from "./web-search/presentation";
import type { RichResult } from "./web-search/rich-results";
// Verification layer (server-side) types, needed for the Evidence-trail rows
// and the post-answer claim audit. Type-only: erased at compile time, so no
// server code enters the browser bundle.
// (The web-verify imports that lived here were retired 2026-10-22 with the
// ledger + claim audit; older stored messages carry those fields as `unknown`.)

export type Role = "user" | "assistant" | "system" | "tool";

export type ChatMode = "chat" | "research";

/** Thinking effort as exposed to the user. */
export type EffortLevel = "off" | "low" | "medium" | "high" | "max";

/* ── Attachments ─────────────────────────────────────────────────────────── */

export type AttachmentKind = "image" | "document" | "video" | "other";

/**
 * Lifecycle of the *content* of an attachment (extraction, frame sampling).
 * Kept separate from upload state because a file can be fully uploaded and
 * still be processing.
 */
export type AttachmentStatus = "pending" | "processing" | "ready" | "error";

export interface AttachmentFrame {
  /** Frame image inlined as a data URL — what the model actually receives. */
  dataUrl: string;
  /** 1-based PAGE number — the image reader's only producer since the media
   *  workers left (2026-12-09). Older saved attachments keep their values. */
  at: number;
  /** F152: document frames name their unit ("slide 1", "sheet 2, cell C4"). */
  label?: string;
}

export interface Attachment {
  id: string;
  name: string;
  kind: AttachmentKind;
  mime: string;
  size: number;
  status: AttachmentStatus;
  error?: string;

  /**
   * What the file actually is, decided from its extension. Drives which
   * extraction path ran and how the content is put into the prompt.
   */
  category?: FileCategory;

  /** Key into the attachment blob store. Absent for ephemeral attachments. */
  blobKey?: string;

  /** Client-only. Never persisted — object URLs die with the document. */
  previewUrl?: string;

  /* Document metadata */
  pages?: number;
  truncated?: boolean;
  /** Extracted plain text, loaded lazily for large documents. */
  text?: string;

  /* Legacy media-era values, read from OLD saved conversations only (2026-12-09:
   * the transcription workers left, so new uploads never set these). */
  transcript?: string;
  durationSec?: number;

  /* Image metadata */
  width?: number;
  height?: number;
  /** Image content inlined as a data URL (canvas-encoded or server-decoded). */
  dataUrl?: string;
  /** Extra pages of a multi-page image (tiff/gif), `at` = 1-based page. */
  frames?: AttachmentFrame[];

  /**
   * F152 audit (2026-11-24): the reader's coverage verdict for this file —
   * in its producer's own words, what could NOT be read (frames, speech, a
   * page, a label). The server sets it on ExtractResponse; the upload used to
   * drop it, so a partially readable file claimed completeness to the model.
   * Absent on older saved attachments: no note, the pre-audit wording rides.
   */
  coverageNote?: string;

  /*
   * Knowledge index (server-side). Set when the content exceeded the prompt
   * budget: the full text + embeddings live under .data/attach-index/<id>/,
   * `spine` is the always-injected table of contents, and `text` carries only
   * a small preview. Retrieval happens per question in the chat
   * route via the attachment_ref part — nothing here is ever truncated away.
   */
  indexed?: boolean;
  indexId?: string;
  chunkCount?: number;
  spine?: string;
}

/* ── Tool calls ──────────────────────────────────────────────────────────── */

export type ToolCallStatus =
  | "streaming" // arguments still arriving from the model
  | "pending" // parsed, queued for execution
  | "awaiting_approval" // gated behind a user confirmation
  | "running"
  | "ok"
  | "error"
  | "denied"
  | "complete"; // tool-call finish-reason arrived

export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON exactly as streamed. Only parse once the stream closes. */
  args: string;
  status: ToolCallStatus;
  resultSummary?: string;
  resultDetail?: unknown;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
}

/* ── Citations ───────────────────────────────────────────────────────────── */

export interface Citation {
  /** 1-based ordinal used to render [1] in the answer. */
  n: number;
  title: string;
  url: string;
  domain: string;
  snippet?: string;
  published?: string;
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: any;
  execute(args: unknown): Promise<any>;
}

/* ── Usage ───────────────────────────────────────────────────────────────── */

export interface Usage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  /** Tokens/s reported by the server when it exposes timings. */
  tokensPerSecond?: number;
  /** Standard usage `completion_tokens_details.reasoning_tokens` (2026-12-10):
   * the reasoning tokens the provider actually spent, kept separate from the
   * answer's completion tokens so displayed usage is accurate. */
  reasoningTokens?: number;
}

/* ── Messages ────────────────────────────────────────────────────────────── */

export type MessageState = "streaming" | "complete" | "error" | "aborted";

/**
 * One persisted interaction state for a ```visualize sandbox (brief
 * 2026-12-10 §7). `data` is bounded at the call site (fitStateData); only
 * meaningful state is kept — never slider drags or keystrokes.
 */
export interface VizStateEntry {
  kind: "saved" | "submitted";
  data: unknown;
  updatedAt: number;
}

export interface Message {
  id: string;
  conversationId: string;
  role: Role;
  content: string;
  /** Reasoning summary the local API explicitly chose to expose. */
  reasoning: string;
  reasoningMs?: number;
  attachments: Attachment[];
  toolCalls: ToolCall[];
  citations: Citation[];
  /**
   * Web-research citations from the gated search pipeline (main-model
   * decision only since 2026-10-22): keyed by sourceId ("S1", "S2", ...),
   * passed to MarkdownRenderer so [S#] markers in the reply become
   * clickable pills.
   */
  webCitations?: Record<string, {
    sourceId: string;
    url: string;
    title: string;
    domain: string;
    publishedAt?: string;
  }>;
  /**
   * P3b action-record law: the server-issued record of what the turn's web
   * tools ACTUALLY did (stamped from the `web_meta` researchLedger frame).
   * Persisted so benchmark audits can score the answer against real tool
   * outcomes instead of the model's account. Display/audit only — never an
   * authority input, never sent upstream.
   */
  webResearchLedger?: NonNullable<StageEvent["researchLedger"]>;
  /**
   * Search-gate summary shown in the Research Trail card: which queries
   * were generated, at what depth/freshness, and which authority decided
   * ("deterministic" Stage-0 bypass, or "main-model").
   */
  searchGate?: {
    depth: string;
    freshness: string;
    decidedBy?: string;
    queries: { query: string; intent: string }[];
  };
  /**
   * P5 (Rich-Results Addendum §55): the deterministic presentation plan for
   * this turn's web evidence — plan only, never model-authored UI.
   */
  presentation?: PresentationPlan;
  /**
   * P5 (Addendum §2): protocol-validated rich-result surfaces for this turn
   * (see lib/web-search/rich-results.ts). The client re-validates with the
   * zod schema before rendering; unknown kinds fall back to a generic card.
   */
  richResults?: RichResult[];
  /**
   * @deprecated renamed `searchGate` on 2026-10-23 (LFM → SEARCH-GATE).
   * Kept ONLY as a back-compat reader for conversations persisted before
   * the rename; new turns never populate it.
   */
  researchLfm?: {
    depth: string;
    freshness: string;
    decidedBy?: string;
    queries: { query: string; intent: string }[];
  };
  /**
   * @deprecated 2026-10-22 — the web-verify ledger and the post-answer claim
   * audit are gone; these fields stay in the type surface only so older
   * stored conversations still parse. New turns never populate them.
   */
  webLedger?: unknown;
  webVerification?: unknown;
  usage?: Usage;
  createdAt: number;
  finishedAt?: number;
  state: MessageState;
  error?: string;
  mode: ChatMode;
  tool_call_id?: string; // for tool role messages
  /** Skill engine: name of the skill that fired for this reply. */
  usedSkill?: string;
  /** Decision Engine mode for this reply: the ONLY renderer/validator allowed. */
  decisionMode?: RendererMode;
  /**
   * Universal generative presentation (brief 2026-12-10): persisted interaction
   * state for this message's ```visualize sandboxes, keyed by stable viz id.
   * `saved` = meaningful state worth keeping across reloads; `submitted` =
   * structured input/results the model should see on the next inference turn
   * (via the compact `visualize_context`, never the full generated source).
   * Rides the conversation document like every other Message field.
   */
  vizState?: Record<string, VizStateEntry>;
  /**
   * Streaming reliability law (2026-11-12): REAL per-action web activity
   * from `web:activity` stage frames (search / read_page, started →
   * completed/failed/cancelled/interrupted, real counts — the last status
   * is the client's turn-end closure stamp, §3 law 2026-11-13) — the ONLY source the
   * processing line may read. Transient display state: buildBody's
   * whitelist (lib/chat/client.ts) never ships it upstream.
   */
  webActivity?: {
    kind: string;
    status: string;
    detail?: string;
    done?: number;
    total?: number;
    round?: number;
  }[];
}

/* ── Conversations ───────────────────────────────────────────────────────── */

export interface ConversationMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  archived: boolean;
  mode: ChatMode;
  /** Last message preview, so the sidebar never needs to load messages. */
  preview: string;
  messageCount: number;
  /** "manual" = user renamed it (never auto-overwritten); "auto" = machine
   * title; absent = legacy document (title may be the first-message copy). */
  titleSource?: "auto" | "manual";
  /** Message count the current auto title was derived from — lets a newer
   * generation win the race against an older in-flight title job. */
  titleGenCount?: number;
  titleGenAt?: number;
  /** Optional user-named group (Recents Groups surface). Absent = ungrouped.
   *  Round-trips untouched through the disk store (whole-doc JSON). */
  group?: string;
  /** true = the user marked this chat unread (Claude parity): sidebar and
   *  modal rows show a dot; opening the chat clears it. */
  unread?: boolean;
}

export interface Conversation {
  id: string;               // mirrors meta.id — satisfies IDB keyPath "id"
  meta: ConversationMeta;
  messages: Message[];
}

/* ── Streaming protocol ──────────────────────────────────────────────────── */

export interface StreamToolCallDelta {
  index: number;
  id?: string;
  name?: string;
  argsChunk?: string;
}

/** Normalised, transport-independent view of one SSE chunk. */
/**
 * Live server-side phase event emitted by app/api/chat/route.ts BEFORE the
 * model's first byte (routing, skill load, attachment retrieval, web-research
 * gate). Carries only real counts measured by the pipeline — the client's
 * progress engine (lib/progress/turnProgress.ts) turns these into honest
 * per-step percentages. Web-tier metadata (citations, gate summary) rides a
 * `web_meta` stage instead of response headers on streamed turns.
 */
export interface StageEvent {
  /** decision_done | skill | retrieval | retrieval_done | web_meta |
   *  web:<PipelineStage> (2026-12-09: browser:<Phase> frames left with
   *  the Browser Panel) */
  stage: string;
  detail?: string;
  /** decision mode at decision_done */
  mode?: RendererMode;
  ms?: number;
  done?: number;
  total?: number;
  coverage?: number;
  /** web:auth_required only: the login-walled URL and its domain. */
  url?: string;
  domain?: string;
  webCitations?: Record<string, {
    sourceId: string;
    url: string;
    title: string;
    domain: string;
    publishedAt?: string;
  }>;
  searchGate?: {
    depth: string;
    freshness: string;
    decidedBy?: string;
    queries: { query: string; intent: string }[];
  };
  /**
   * P5 (Addendum §55/§57): presentation plan carried on `web_meta` so the
   * client knows which surfaces the turn opted into. Declaration order is
   * the wire key order — ⇔ stages.rs `presentation`.
   */
  presentation?: PresentationPlan;
  /**
   * P5 (Addendum §57–§58): the validated rich-result surfaces riding the
   * `web_meta` frame (the OVERWRITE law applies: a later web_meta replaces
   * the whole set). ⇔ stages.rs `rich_results`.
   */
  richResults?: RichResult[];
  /**
   * P3b action-record law (staged-research brief §7–§8): the server-issued
   * record of every web tool action the turn ACTUALLY attempted (attempts,
   * retrievals, failures, rejections) — not the model's account of them.
   * Carried on `web_meta` so persisted messages and benchmark audits can
   * compare the answer against real tool outcomes. Never travels upstream
   * (client.ts buildBody drops message-level metadata; the request builder
   * here never copies it into tool messages). ⇔ stages.rs `research_ledger`.
   */
  researchLedger?: {
    toolRounds: number;
    actions: {
      tool: string;
      round: number;
      ok: boolean;
      error?: string;
      requested: number;
      retrieved: number;
      failed: number;
      /** WS18 (audit item 18) ⇔ tools.ts ToolActionRecord: server-minted
       *  session-unique action id + ISO stamp, and exact provenance —
       *  the targets issued (refusals included), per-failure classifier
       *  codes, and the [S#] sources this action minted. */
      id: string;
      at: string;
      queries?: string[];
      urls?: string[];
      failures?: { target: string; code: string }[];
      sources?: string[];
    }[];
  };
  /** P5 §58 `web:surface_*` frames: the surface's id / kind / revision. */
  surfaceId?: string;
  surfaceKind?: string;
  surfaceRevision?: number;
  /**
   * Streaming reliability law (2026-11-12):
   * `web:activity` frames — the real per-action tool activity
   * (kind ⇔ stages.rs `activity`, lifecycle ⇔ `activity_status`, model
   * round ⇔ `round`; `detail` carries the safe query/domain, `done`/`total`
   * carry the REAL retrieval counts). Never a timer guess.
   * `web:content_revise` frames — an in-place correction of answer bytes
   * already streamed live: `content_cut_to` is the UTF-16 code-unit offset
   * into the turn's displayed content where the revision starts,
   * `content_text` replaces everything from that offset on.
   * Declaration order is the wire key order — ⇔ stages.rs field order ⇔
   * manifest ledger.
   */
  activity?: string;
  activityStatus?: string;
  round?: number;
  contentCutTo?: number;
  contentText?: string;
  /** @deprecated pre-rename spelling (2026-10-23); read as a fallback. */
  researchLfm?: {
    depth: string;
    freshness: string;
    decidedBy?: string;
    queries: { query: string; intent: string }[];
  };
}

export interface StreamEvent {
  content?: string;
  reasoning?: string;
  toolCalls?: StreamToolCallDelta[];
  finishReason?: string | null;
  /** Truthful failure detail carried by a `ruke_error` frame (or the
   * transport error itself) — the UI shows this instead of inventing a
   * generic label (brief 2026-11-13: never bury the real reason). */
  errorMessage?: string;
  usage?: Usage;
  /** Server progress phase (ruke_stage SSE frame). */
  stage?: StageEvent;
}

/* ── Research orchestration ──────────────────────────────────────────────── */

export interface ResearchStep {
  index: number;
  label: string;
  status: "pending" | "active" | "done" | "failed";
}

export type ResearchEvent =
  | { type: "plan"; steps: ResearchStep[] }
  | { type: "step"; index: number; status: ResearchStep["status"]; label?: string }
  | { type: "tool_call"; call: ToolCall }
  | { type: "tool_result"; id: string; status: ToolCallStatus; summary: string; detail?: unknown }
  | { type: "citation"; citation: Citation }
  | { type: "reasoning_delta"; text: string }
  | { type: "content_delta"; text: string }
  | { type: "usage"; usage: Usage }
  | { type: "approval_request"; call: ToolCall; reason: string }
  | { type: "notice"; level: "info" | "warn"; message: string }
  | { type: "error"; message: string; recoverable: boolean }
  | { type: "done" };

/* ── Search ──────────────────────────────────────────────────────────────── */

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  domain: string;
  published?: string;
}
