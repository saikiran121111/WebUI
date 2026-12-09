"use client";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Copy, Check, Pencil, CheckCircle2, AlertCircle, Zap, ChevronRight } from "lucide-react";
import { cn } from "../lib/utils";
import MarkdownRenderer from "./MarkdownRenderer";
import ProcessingStatus from "./ProcessingStatus";
import RukeMark from "./ui/RukeMark";
import { copyText } from "../lib/render/clipboard";
import { RichResultsBlock } from "./web-results/RichResultRenderer";
import { SourcesFooter } from "./web-results/SourcesPanel";
import type { Message } from "../lib/types";
import "../styles/messages.css";

// A user message pasted longer than this starts collapsed to a few lines —
// people rarely re-read their own prompts, but they can expand on demand.
const USER_MSG_COLLAPSE_CHARS = 600;
const USER_MSG_COLLAPSE_LINES = 12;

interface ChatMessageProps {
  message: Message;
  onEdit: (messageId: string, newContent: string) => void;
  /** Lets interactive widgets (```widget forms) send validated follow-ups. */
  onSend?: (text: string) => void;
}

/**
 * A single chat message. Memoized; the outer list in app/page.tsx owns the
 * one-shot entrance animation, so the message tree is stable between stream
 * chunks (only the live message's content changes — no per-token remounts).
 *
 * V7 migration (2026-12-09): messages frame on `.message` (margin-bottom 28,
 * density overrides in tokens.css); user turns are right-aligned `.bubble-user`
 * (17/17/5/17 radius, --theme-bubble); assistant turns carry the 23px RukeMark
 * beside a `.message-body` column; the reasoning trigger stays a real button
 * (thinking-trigger / "View reasoning" / "Hide reasoning" contracts) wearing
 * the V7 state-dot + chevron + elapsed styling; actions live in `.msg-tools`.
 */
export default memo(function ChatMessage({ message, onEdit, onSend }: ChatMessageProps) {
  const { role, content, reasoning, reasoningMs, state, toolCalls, attachments, citations, error, usedSkill } = message;
  const isUser = role === "user";
  // A pasted URL is a piece of the user's own message — surface it as an
  // attachment chip (what the model reads as "attached URL"), never as a
  // giant text blob inside the bubble.
  const urls = useMemo(
    () => (isUser
      ? Array.from(content.matchAll(/https?:\/\/\S+/g)).map((m) => m[0])
      : []),
    [isUser, content],
  );
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState("");
  const [userMsgExpanded, setUserMsgExpanded] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);

  const isLongUserMessage = isUser
    && (content.length >= USER_MSG_COLLAPSE_CHARS
        || (content.match(/\n/g)?.length ?? 0) >= USER_MSG_COLLAPSE_LINES - 1);

  useEffect(() => {
    if (isEditing && editRef.current) {
      editRef.current.focus();
      editRef.current.setSelectionRange(editRef.current.value.length, editRef.current.value.length);
    }
  }, [isEditing]);

  const handleCopy = useCallback(async () => {
    const ok = await copyText(content);
    setCopyStatus(ok ? "copied" : "failed");
    setTimeout(() => setCopyStatus("idle"), 2000);
  }, [content]);

  const startEdit = useCallback(() => {
    setEditValue(content);
    setIsEditing(true);
  }, [content]);

  const confirmEdit = useCallback(() => {
    const trimmed = editValue.trim();
    if (!trimmed || trimmed === content) {
      setIsEditing(false);
      return;
    }
    setIsEditing(false);
    onEdit(message.id, trimmed);
  }, [editValue, content, message.id, onEdit]);

  const handleEditKey = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); confirmEdit(); }
    else if (e.key === "Escape") setIsEditing(false);
  }, [confirmEdit]);

  /**
   * Citation map for the markdown renderer: every [S#] marker in the answer
   * becomes a clickable pill that opens the source URL. With the web-verify
   * ledger gone (2026-10-22), the pills carry no per-source verdict badge —
   * what a source established is up to the model to say in the answer.
   */
  const citationMap = useMemo(
    () => (message.webCitations && Object.keys(message.webCitations).length > 0
      ? message.webCitations
      : undefined),
    [message.webCitations],
  );

  // P5 rich-results surfaces (§57–§59): validated on BOTH servers and again
  // client-side in useChat; the surfaces render UNDER the prose answer —
  // they never replace it (§54), and they render as soon as the surface
  // frames arrive, even mid-stream.
  const richSurfaces = message.richResults?.length ? message.richResults : undefined;

  // ── User message ──────────────────────────────────────────────────────
  if (isUser) {
    return (
      <div className="message user-message">
        <div className="bubble-user">
          <p
            data-testid="user-message-bubble"
            className={cn(
              "whitespace-pre-wrap select-text break-words",
              isLongUserMessage && !userMsgExpanded && "user-msg-collapsed",
            )}
          >
            {content}
          </p>
          {isLongUserMessage && (
            <button
              onClick={() => setUserMsgExpanded(v => !v)}
              data-testid="user-msg-toggle"
              aria-expanded={userMsgExpanded}
              className="user-msg-toggle">
              {userMsgExpanded ? "Show less" : "Show more"}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                className={cn(userMsgExpanded && "rotate-180")}>
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          )}
          {attachments.length > 0 && (
            <div className="bubble-chip-row select-text">
              {attachments.map(att => (
                <span key={att.id} className="bubble-chip">{att.name}</span>
              ))}
            </div>
          )}
          {urls.length > 0 && (
            <div className="bubble-chip-row select-text">
              {urls.map((u, i) => (
                <a key={i} href={u} target="_blank" rel="noopener noreferrer"
                  className="bubble-chip" title={u}>
                  {hostOf(u)}
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Edit button — outside bubble, appears on hover/focus */}
        {state !== "streaming" && (
          <button onClick={startEdit}
            className="msg-edit-btn"
            aria-label="Edit message">
            <Pencil className="ui-icon" />
          </button>
        )}

        {/* Edit modal — clean, theme-matched */}
        <AnimatePresence>
          {isEditing && (
            <EditModal
              value={editValue}
              onChange={setEditValue}
              onCancel={() => setIsEditing(false)}
              onSave={confirmEdit}
              textareaRef={editRef}
              onKeyDown={handleEditKey}
            />
          )}
        </AnimatePresence>
      </div>
    );
  }

  // ── Assistant message ─────────────────────────────────────────────────
  return (
    <div
      className="message assistant"
      id={"msg-" + message.id}
      data-testid="assistant-message"
      data-state={state}
    >
      {/* V7 assistant mark — 23px frame holding the 18px Ruke glyph. */}
      <div className="assistant-mark" aria-hidden="true">
        <RukeMark />
      </div>

      <div className="message-body">
        {/* Skill engine: the pill names the skill that fired for this reply. */}
        {usedSkill && (
          <div className="used-skill-row" data-testid="used-skill-pill">
            <Zap className="ui-icon used-skill-icon" />
            <span>
              Used skill: <span className="used-skill-name">{usedSkill}</span>
            </span>
          </div>
        )}

        {/* Reasoning block — V7 state dot + chevron + elapsed; the old
            standalone "Thought for Ns" line folded into the trigger row
            (greeting.spec still finds /Thought for/ as visible text). */}
        {reasoning && (
          <ReasoningBlock
            text={reasoning}
            reasoningMs={reasoningMs}
            streaming={state === "streaming"}
          />
        )}

        {/* Error state — neutral surface, symbol + label, no red */}
        {error && (
          <div className="msg-note">
            <AlertCircle className="ui-icon msg-note-icon" />
            <div className="flex-1">
              <p className="msg-note-text">{error}</p>
            </div>
          </div>
        )}

        {/* Tool calls */}
        {toolCalls.length > 0 && (
          <div className="tool-call-list">
            {toolCalls.map(tc => (
              <div key={tc.id} className="tool-call-row">
                <div className="flex-1">
                  <span className="font-mono tool-call-name">{tc.name}</span>
                  {tc.args && (
                    <span className="font-mono tool-call-args">
                      {tc.args.slice(0, 100)}
                    </span>
                  )}
                </div>
                {tc.status === "error" && <AlertCircle className="ui-icon tool-call-flag" />}
                {tc.status === "ok" && <CheckCircle2 className="ui-icon tool-call-flag" />}
              </div>
            ))}
          </div>
        )}

        {/* Main content — user-selectable so answers (including their [S#]
            source pills) can be copied/quoted in one motion. */}
        {content && (
          <div className="msg-content select-text" data-testid="answer-body">
            <MarkdownRenderer
              content={content}
              streaming={state === "streaming"}
              onSend={onSend}
              decisionMode={message.decisionMode}
              citationMap={citationMap}
            />
            {message.fenceRepair && (
              <div className="fence-repair-note" data-testid="fence-repair-note">{message.fenceRepair}</div>
            )}
            {citations.length > 0 && (
              <CitationsBlock citations={citations} />
            )}
          </div>
        )}

        {/* P5 rich-result surfaces (parallel to FenceRouter per §4 — artifacts
            stay in markdown fences; retrieved web surfaces ride web_meta). */}
        {richSurfaces && (
          <div className="mt-3">
            <RichResultsBlock
              surfaces={richSurfaces}
              citationMap={citationMap}
              onFollowUp={onSend}
            />
          </div>
        )}

        {/* Streaming cursor */}
        {state === "streaming" && content && (
          <span className="stream-cursor animate-pulse" />
        )}

        {/* Live processing line — the event-driven activity line (streaming
            reliability law 2026-11-12: answer + narration stream LIVE, so
            "nothing displayed yet" is no longer the only wait window). While
            the turn streams, the line mounts when sources exist (clickable
            trail alongside streamed text), when a real `web:activity` action
            is in flight (search/read_page mid-round), or during the classic
            first-token wait; pills carry on once the turn settles. */}
        {state === "streaming" &&
          (Object.keys(message.webCitations ?? {}).length > 0 ||
            message.webActivity?.some(a => a.status === "started") ||
            (!content && !reasoning)) && (
          <ProcessingStatus message={message} />
        )}

        {/* Actions — V7 msg-tools row (.wr-action keeps web-results styling) */}
        {state !== "streaming" && state !== "error" && (
          <div className="msg-tools">
            {content && (
              <button onClick={handleCopy} aria-live="polite"
                className={cn("msg-copy-btn", copyStatus === "copied" && "is-copied", copyStatus === "failed" && "is-failed")}>
                {copyStatus === "copied"
                  ? <><Check className="ui-icon" /><span>Copied</span></>
                  : copyStatus === "failed"
                    ? <><AlertCircle className="ui-icon" /><span>Failed</span></>
                    : <><Copy className="ui-icon" /><span>Copy</span></>}
              </button>
            )}
            {citationMap && (
              <SourcesFooter citationMap={citationMap} content={content} />
            )}
          </div>
        )}
      </div>
    </div>
  );
});

function ReasoningBlock({ text, reasoningMs, streaming }: {
  text: string;
  reasoningMs?: number;
  streaming: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  // Stream-following inside the reasoning box, mirroring the chat list's
  // direction-aware pin in app/page.tsx: while the viewport sits at the
  // bottom, streamed reasoning pins scrollTop to scrollHeight (one rAF per
  // frame). Any upward movement unpins; scrolling back within 8px of the
  // bottom re-pins and the trail resumes.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(true);
  const pinRafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!expanded) return;
    const c = boxRef.current;
    if (!c) return;
    pinnedRef.current = true;
    let lastScrollTop = c.scrollTop;
    const onScroll = () => {
      const wentUp = c.scrollTop < lastScrollTop - 1;
      lastScrollTop = c.scrollTop;
      const dist = c.scrollHeight - c.scrollTop - c.clientHeight;
      if (wentUp && dist > 8) pinnedRef.current = false;
      else if (dist <= 8) pinnedRef.current = true;
    };
    const onWheel = (e: WheelEvent) => {
      // Synchronous unpin: a rAF pin scheduled earlier this frame must not
      // yank the user back up before the scroll event fires.
      if (e.deltaY < 0) pinnedRef.current = false;
      else onScroll();
    };
    c.addEventListener("scroll", onScroll, { passive: true });
    c.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      c.removeEventListener("scroll", onScroll);
      c.removeEventListener("wheel", onWheel);
      if (pinRafRef.current != null) {
        cancelAnimationFrame(pinRafRef.current);
        pinRafRef.current = null;
      }
    };
  }, [expanded]);

  useEffect(() => {
    if (!expanded || !pinnedRef.current) return;
    if (pinRafRef.current != null) return;
    pinRafRef.current = requestAnimationFrame(() => {
      pinRafRef.current = null;
      const c = boxRef.current;
      if (c && pinnedRef.current) c.scrollTop = c.scrollHeight;
    });
  }, [text, expanded]);

  return (
    <div className="reasoning-block" data-state={streaming ? "active" : "complete"}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="thinking-trigger"
        aria-expanded={expanded}
      >
        <span className="reasoning-state-dot" aria-hidden="true" />
        <span>{expanded ? "Hide reasoning" : "View reasoning"}</span>
        {reasoningMs ? (
          <span className="reasoning-elapsed">Thought for {formatDuration(reasoningMs)}</span>
        ) : null}
        <ChevronRight className="reasoning-chevron" aria-hidden="true" />
      </button>
      {expanded && (
        <motion.div
          ref={boxRef}
          // §3 nested-scroll boundary: the chat-list controller ignores
          // wheel/touch events originating inside this scroller (its own
          // controller above owns the intent).
          data-nested-scroll
          initial={{ opacity: 0, height: 0, marginTop: 0 }}
          animate={{ opacity: 1, height: "auto", marginTop: 8 }}
          transition={{ duration: 0.25, ease: [0.25, 0.1, 0.25, 1] }}
          className="thinking-expanded"
        >
          {/* No copy button here — user request 2026-12-09 ("we don't need
              copy for thinking"); the message copy stays in msg-tools. */}
          <div className="reasoning-detail">
            {text}
          </div>
        </motion.div>
      )}
    </div>
  );
}

function CitationsBlock({ citations }: { citations: any[] }) {
  return (
    <div className="citations-block">
      <div className="citations-heading">
        Sources
      </div>
      {citations.map(c => (
        <a key={c.n} href={c.url} target="_blank" rel="noopener noreferrer"
          className="citation-row">
          <span className="citation-index">[{c.n}]</span>
          <div className="citation-body">
            <div className="citation-title">
              {c.title}
            </div>
            <div className="citation-domain">{c.domain}</div>
          </div>
          <svg className="citation-ext ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M7 17 17 7M7 7h10v10" />
          </svg>
        </a>
      ))}
    </div>
  );
}

function EditModal({
  value, onChange, onCancel, onSave, textareaRef, onKeyDown,
}: {
  value: string;
  onChange: (v: string) => void;
  onCancel: () => void;
  onSave: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-label="Edit message"
    >
      <div className="edit-modal-backdrop" />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        onClick={e => e.stopPropagation()}
        className="surface-glass relative w-full max-w-lg rounded-2xl edit-modal-panel"
      >
        <textarea
          ref={textareaRef as React.RefObject<HTMLTextAreaElement>}
          value={value}
          onChange={e => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          rows={4}
          autoFocus
          className="edit-modal-textarea"
          placeholder="Edit message…"
        />
        <div className="edit-modal-footer">
          <button onClick={onCancel}
            className="edit-modal-cancel">
            Cancel
          </button>
          <button onClick={onSave} disabled={!value.trim()}
            className="edit-modal-save">
            Save & regenerate
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 1) return "<1s";
  if (s < 60) return s + "s";
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return m + "m " + rs + "s";
}