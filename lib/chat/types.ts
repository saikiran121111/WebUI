import type { Attachment } from "../types";
import type { RendererMode } from "../decision/types";

export interface ChatRequest {
  messages: OpenAIMessage[];
  model?: string;
  stream?: boolean;
  temperature?: number;
  top_p?: number;
  max_tokens?: number;
  reasoning_effort?: string;
  tools?: any[];
  attachments?: Attachment[];
  /** Pin the mode for a follow-up round (fence repair) — skips re-deciding. */
  decision_mode?: RendererMode;
  /**
   * Internal transport marker. "compact" = the Context Compaction Engine's
   * own call: the route must NOT run slash routing, the Decision Engine,
   * skill injection, or the web-research gate over it — the compaction
   * system prompt IS the contract and the history must stay verbatim.
   */
  purpose?: "compact";
  /**
   * 2026-12-09: `conversation_id` replaces `browser_session` as the
   * neutral conversation identity on EVERY chat send — presence alone
   * does NOT route the turn; it is research-journal and attachment
   * IDENTITY only. The server consumes the key before forwarding and
   * strips it — it never reaches upstream. Compaction calls never set
   * it (their own path).
   */
  conversation_id?: string;
  /**
   * P1 clock grounding: the browser's IANA zone —
   * `Intl.DateTimeFormat().resolvedOptions().timeZone`. The chat route uses
   * it for the per-turn <runtime_clock> block (session-local time for the
   * user who is asking) and deletes the key before forwarding, like
   * conversation_id — it never reaches upstream.
   */
  timezone?: string;
  /**
   * Universal generative presentation (brief 2026-12-10 §7): a COMPACT summary
   * of this conversation's saved/submitted ```visualize interaction state, so
   * the model can reason about what the user did inside an interface without
   * the full generated source riding the history. The chat route injects it as
   * an ephemeral system block and strips the key before forwarding — it never
   * reaches upstream (same law as conversation_id / timezone).
   */
  visualize_context?: unknown[];
}

/**
 * The wire format reuses the app's attachment model — one definition, so a
 * field added for extraction can never drift between client and request body.
 */
export type { Attachment };

export interface ToolDef {
  name: string;
  description: string;
  parameters: any;
  execute(args: unknown): Promise<any>;
}

export type ChatStreamCallback = (ev: any) => void;

export interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  reasoning_content?: string | null;
  tool_calls?: any[];
  tool_call_id?: string;
  /** Files attached to this message; expanded into content parts on send. */
  attachments?: Attachment[];
}
