"use client";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, AlertCircle, WrapText, ListOrdered, ChevronDown, ChevronUp, Download } from "lucide-react";
import { highlightCode, type HighlightResult } from "../../lib/render/highlight";
import { resolveLanguage } from "../../lib/render/languages";
import { copyText } from "../../lib/render/clipboard";

/**
 * Throttle interval for highlighting an ACTIVELY STREAMING fence.  A local
 * model emits tokens faster than any pure debounce can settle (the old
 * 150 ms debounce reset on every chunk and Shiki never ran until the fence
 * closed — that is why colors appeared only after generation finished).
 * Colors must land DURING generation, so highlighting is throttled, not
 * debounced: at most one Shiki pass per interval while tokens keep flowing,
 * plus one immediate pass when streaming ends.  A pass's result is NEVER
 * discarded just because a newer chunk arrived — chunks land faster than
 * Shiki tokenizes, so throwing in-flight results away (the old per-effect
 * `cancelled` flag) meant colors only ever painted during a quiet gap, i.e.
 * after generation.  Results apply unless the block unmounted or a newer
 * pass already painted.  Blocks past LONG_BLOCK_CHARS highlight at a relaxed
 * cadence instead of staying plain, so long answers colorize mid-stream too
 * without saturating the stream's frame budget.
 */
const STREAM_HIGHLIGHT_INTERVAL_MS = 400;
const LONG_BLOCK_INTERVAL_MS = 1_500;
const LONG_BLOCK_CHARS = 10_000;
const COLLAPSE_AFTER_LINES = 24;

interface CodeBlockProps {
  code: string;
  lang: string;
  streaming?: boolean;
}

/**
 * Fenced code block: Shiki-highlighted body, header with honest language
 * label and working controls. Copy always uses the canonical `code` string,
 * never the rendered HTML, so pasted output is character-for-character exact.
 */
export default memo(function CodeBlock({ code, lang, streaming = false }: CodeBlockProps) {
  const resolved = useMemo(() => resolveLanguage(lang), [lang]);
  // Grammar-less blocks render as raw text forever — style them for reading
  // comfort (.code-plain in code.css) and seed the wrap control ON so long
  // lines never hide behind a horizontal scrollbar.
  const isPlain = !resolved.loader;
  const [html, setHtml] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [lineNumbers, setLineNumbers] = useState(false);
  const [wrap, setWrap] = useState(isPlain);
  const [expanded, setExpanded] = useState(false);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lineCount = useMemo(() => code.split("\n").length, [code]);
  const collapsible = lineCount > COLLAPSE_AFTER_LINES;

  // Throttle: while streaming, one Shiki pass per interval at most and never
  // two at once (backpressure keeps long blocks from piling passes up).  The
  // final chunk (streaming = false) triggers an immediate, unthrottled pass.
  const lastHighlightAt = useRef(0);
  const highlightSeq = useRef(0);
  const appliedSeq = useRef(0);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!resolved.loader) {
      setHtml(null);
      return;
    }
    const apply = (seq: number, result: HighlightResult | null) => {
      // A newer chunk must NOT cancel an in-flight pass — that was the bug
      // that kept colors off until generation finished.  Only two things
      // discard a result: unmount, or a newer pass that already painted.
      if (!mounted.current || seq < appliedSeq.current) return;
      appliedSeq.current = seq;
      setHtml(result?.html ?? null);
    };
    const run = () => {
      if (inFlight.current) return; // backpressure: one pass at a time
      inFlight.current = true;
      lastHighlightAt.current = Date.now();
      const seq = ++highlightSeq.current;
      void highlightCode(code, lang).then(result => {
        inFlight.current = false;
        apply(seq, result);
      });
    };
    // While actively streaming: throttled — colors keep landing mid-stream.
    if (streaming) {
      const interval = code.length > LONG_BLOCK_CHARS ? LONG_BLOCK_INTERVAL_MS : STREAM_HIGHLIGHT_INTERVAL_MS;
      const wait = interval - (Date.now() - lastHighlightAt.current);
      if (wait <= 0) {
        run();
        return;
      }
      const timer = setTimeout(run, wait);
      return () => clearTimeout(timer);
    }
    // Streaming just ended: final pass, immediate and unthrottled.
    lastHighlightAt.current = Date.now();
    const seq = ++highlightSeq.current;
    void highlightCode(code, lang).then(result => apply(seq, result));
  }, [code, lang, resolved.loader, streaming]);

  useEffect(() => () => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
  }, []);

  const flashStatus = useCallback((status: "copied" | "failed") => {
    setCopyStatus(status);
    if (statusTimer.current) clearTimeout(statusTimer.current);
    statusTimer.current = setTimeout(() => setCopyStatus("idle"), 2000);
  }, []);

  const handleCopy = useCallback(async () => {
    const ok = await copyText(code);
    flashStatus(ok ? "copied" : "failed");
  }, [code, flashStatus]);

  const handleDownload = useCallback(() => {
    const ext = resolved.key ?? "txt";
    const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `snippet.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }, [code, resolved]);

  const bodyClass = [
    "code-block-body",
    lineNumbers ? "line-numbers" : "",
    wrap ? "code-wrap" : "",
    collapsible && !expanded ? "code-collapsed" : "",
  ].filter(Boolean).join(" ");

  return (
    <div
      className={"code-block" + (isPlain ? " code-plain" : "")}
      data-testid="code-block"
      data-lang={resolved.label}
    >
      <div className="code-block-header">
        <span className="code-block-lang">{resolved.label}</span>
        <div className="code-block-controls">
          {collapsible && (
            <button
              onClick={() => setExpanded(v => !v)}
              className="code-block-ctl"
              aria-label={expanded ? "Collapse code" : "Expand code"}
              title={expanded ? "Collapse" : `Show all ${lineCount} lines`}
            >
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            onClick={() => setLineNumbers(v => !v)}
            className={"code-block-ctl" + (lineNumbers ? " is-active" : "")}
            aria-label="Toggle line numbers"
            aria-pressed={lineNumbers}
            title="Line numbers"
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setWrap(v => !v)}
            className={"code-block-ctl" + (wrap ? " is-active" : "")}
            aria-label="Toggle line wrapping"
            aria-pressed={wrap}
            title="Wrap lines"
          >
            <WrapText className="w-3.5 h-3.5" />
          </button>
          {collapsible && (
            <button onClick={handleDownload} className="code-block-ctl" aria-label="Download code" title="Download">
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={handleCopy}
            className="code-block-copy"
            aria-label="Copy code"
            data-testid="code-copy-btn"
          >
            {copyStatus === "copied" ? <Check className="w-3.5 h-3.5 text-white/80" />
              : copyStatus === "failed" ? <AlertCircle className="w-3.5 h-3.5 text-white/60" />
                : <Copy className="w-3.5 h-3.5" />}
            <span aria-live="polite" className="text-xs">
              {copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Failed" : "Copy"}
            </span>
          </button>
        </div>
      </div>
      <div className={bodyClass} data-testid="code-body">
        {html
          ? <div dangerouslySetInnerHTML={{ __html: html }} />
          : <pre><code>{code}</code></pre>}
      </div>
    </div>
  );
});
