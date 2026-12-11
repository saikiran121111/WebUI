"use client";
/**
 * UniversalResponseRenderer — the ONE public assistant-response rendering
 * entry point (brief 2026-12-10 §3/§13). It composes the two rendering paths
 * into a single continuous native response:
 *
 *   • Native content — MarkdownRenderer (text, code, math, tables, links,
 *     images) with the reserved ```visualize fence routed, by FenceRouter, to
 *     the sandboxed GeneratedVisual renderer. Generated and native content
 *     interleave in document order; nothing is forced into a separate panel.
 *   • Web-search rich-result surfaces (P5) and the citation list render under
 *     the prose, exactly as before.
 *
 * ChatMessage owns the message chrome (reasoning, error, tool calls, actions);
 * everything that presents the ANSWER lives here.
 */
import { memo } from "react";
import MarkdownRenderer from "./MarkdownRenderer";
import { RichResultsBlock } from "./web-results/RichResultRenderer";
import type { Message } from "../lib/types";
import type { CitationEntryLite } from "./web-results/richResultContext";

export interface UniversalResponseRendererProps {
  message: Message;
  citationMap?: Record<string, CitationEntryLite>;
  onSend?: (text: string) => void;
  /** Persist a ```visualize interaction state (bound to this message). */
  onVizState?: (vizId: string, entry: import("../lib/types").VizStateEntry) => void;
  /** Resolve an approved asset reference to a data URL (conversation uploads). */
  resolveAsset?: (ref: string) => string | null;
}

export default memo(function UniversalResponseRenderer({
  message,
  citationMap,
  onSend,
  onVizState,
  resolveAsset,
}: UniversalResponseRendererProps) {
  const { content, citations, richResults, state, decisionMode } = message;
  const streaming = state === "streaming";
  const hasRich = richResults && richResults.length > 0;

  return (
    <>
      {content && (
        <div className="msg-content select-text" data-testid="answer-body">
          <MarkdownRenderer
            content={content}
            streaming={streaming}
            onSend={onSend}
            decisionMode={decisionMode}
            citationMap={citationMap}
            messageId={message.id}
            conversationId={message.conversationId}
            vizState={message.vizState}
            onVizState={onVizState}
            resolveAsset={resolveAsset}
          />
          {citations.length > 0 && <CitationsBlock citations={citations} />}
        </div>
      )}

      {hasRich && (
        <div className="mt-3">
          <RichResultsBlock
            surfaces={richResults!}
            citationMap={citationMap}
            onFollowUp={onSend}
          />
        </div>
      )}
    </>
  );
});

function CitationsBlock({ citations }: { citations: Message["citations"] }) {
  return (
    <div className="citations-block">
      <div className="citations-heading">Sources</div>
      {citations.map((c) => (
        <a key={c.n} href={c.url} target="_blank" rel="noopener noreferrer" className="citation-row">
          <span className="citation-index">[{c.n}]</span>
          <div className="citation-body">
            <div className="citation-title">{c.title}</div>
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