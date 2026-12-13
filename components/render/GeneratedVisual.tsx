"use client";
/**
 * GeneratedVisual — the ONE universal renderer for generated content (brief
 * 2026-12-10 §3/§9). The model's ```visualize fragment runs inside an
 * OPAQUE-ORIGIN sandboxed iframe (`allow-scripts`, never allow-same-origin)
 * under a restrictive CSP, so it cannot reach the parent DOM, conversation
 * storage, auth, cookies, the filesystem, internal APIs, the network, or
 * popups. The host bridge (saveState / submit / sendMessage) is the only way
 * back out, and every inbound message is bound to THIS iframe's contentWindow
 * AND the stable viz id — origin is "null" for an opaque sandbox, so origin
 * checks alone are never trusted.
 *
 * Native integration: transparent surface, automatic content height (no nested
 * scrollbar), responsive width, host theme variables injected and kept live,
 * host typography inherited. No borders, headers, preview labels or cards.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MAX_VISUALIZE_SOURCE_BYTES,
  MAX_STATE_BYTES,
  STATE_TOO_LARGE,
  buildVisualizeDocument,
  deriveVisualizeId,
  fitStateData,
  isMalformedVisualSource,
  parseBridgeMessage,
  type VizStateEntry,
} from "../../lib/render/visualize";
import "../../styles/visualize.css";

/** Theme custom properties generated content inherits (tokens.css names). */
const THEME_VARS = [
  "--theme-bg", "--theme-workspace", "--theme-panel", "--theme-panel-2",
  "--theme-input", "--theme-surface", "--theme-surface-2", "--theme-surface-3",
  "--theme-hover", "--theme-active", "--theme-text", "--theme-text-soft",
  "--theme-muted", "--theme-muted-2", "--theme-border", "--theme-border-strong",
  "--theme-accent", "--theme-accent-soft", "--theme-shadow", "--theme-overlay",
  "--theme-bubble", "--theme-bubble-text", "--theme-send", "--theme-send-text",
  "--ruke-font", "--ruke-reading", "--chat-text", "--reading-line",
  "--ui-scale", "--reading-max",
];

/** The host document root's USED color-scheme (tokens.css declares it). */
function hostColorScheme(): string {
  if (typeof window === "undefined") return "normal";
  return getComputedStyle(document.documentElement).colorScheme || "normal";
}

/** Exact computed conversation background (token), never hardcoded white. */
function hostBackground(): string {
  if (typeof window === "undefined") return "#080808";
  return getComputedStyle(document.documentElement).getPropertyValue("--theme-bg").trim() || "#080808";
}

export function readThemeVars(): string {
  if (typeof window === "undefined") return "";
  const cs = getComputedStyle(document.documentElement);
  const parts: string[] = [];
  for (const name of THEME_VARS) {
    const value = cs.getPropertyValue(name).trim();
    if (value) parts.push(name + ":" + value);
  }
  // CSS Color Adjustment Level 1: when the iframe element's used color-scheme
  // and the embedded root's used color-scheme disagree, the browser paints an
  // OPAQUE canvas (light `normal` default = #FFFFFF) over `background:
  // transparent`. Declare the host's scheme on the embedded root so the two
  // used values match and the canvas stays transparent on every theme.
  parts.push("color-scheme:" + hostColorScheme());
  return parts.join(";");
}

/** Ready watchdog: a sandbox that never reports back is failed, not loading. */
const READY_TIMEOUT_MS = 6000;
/** A sandbox whose heartbeat is older than this (≈3 missed 3s beats) is hung. */
const HEARTBEAT_STALE_MS = 9000;
/**
 * Bounded recovery (brief §1): a sandbox that never posts `ready` is usually a
 * TRANSIENT initialization race (a busy main thread, a deferred srcDoc parse),
 * not a dead visual — refreshing the conversation fixes exactly these. One
 * bounded remount (same viz id + frozen state, so identity is preserved) gives
 * it a fresh attempt before the honest fallback. A visual that fails again, or
 * fails AFTER ready (hang / script error), is never retried — that prevents
 * duplicate initialization and animation loops.
 */
const MAX_READY_RETRIES = 1;

/**
 * Resolve one asset reference for the sandbox. `image:<url>` is a RETRIEVED web
 * image — the host fetches it through the SSRF-guarded /api/visual-asset route
 * (the sandbox never networks). Any other reference is a conversation upload,
 * resolved locally from the message's attachments. Returns a data URL or null.
 */
const assetRequests = new Map<string, Promise<string | null>>();

export async function resolveVisualAssetRef(
  ref: string | undefined,
  resolveAttachment?: (r: string) => string | null,
): Promise<string | null> {
  if (typeof ref !== "string" || !ref) return null;
  if (ref.startsWith("image:")) {
    let pending = assetRequests.get(ref);
    if (!pending) {
      pending = fetch("/api/visual-asset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: ref.slice("image:".length) }),
      }).then(async res => {
        if (!res.ok) return null;
        const j = await res.json();
        return typeof j.dataUrl === "string" ? j.dataUrl : null;
      }).catch(() => null).finally(() => assetRequests.delete(ref));
      assetRequests.set(ref, pending);
    }
    return pending;
  }
  return resolveAttachment ? resolveAttachment(ref) : null;
}

type Status = "building" | "ready" | "failed";

// A message from one sandbox should only visit that sandbox's handler.
// The handler still verifies its live frame and the visual ID before use.
const visualHandlers = new Map<MessageEventSource, (event: MessageEvent) => void>();
function routeVisualMessage(event: MessageEvent) {
  if (event.source) visualHandlers.get(event.source)?.(event);
}

interface GeneratedVisualProps {
  source: string;
  messageId: string;
  conversationId?: string;
  /** Persisted state for this message's visuals, keyed by viz id. */
  vizState?: Record<string, VizStateEntry>;
  /** Persist an interaction state (bound to messageId by the provider). */
  onVizState?: (vizId: string, entry: VizStateEntry) => void;
  /** Explicit model follow-up requested by the interface. */
  onSend?: (text: string) => void;
  /** Resolve an approved asset reference to a data URL (conversation uploads). */
  resolveAsset?: (ref: string) => string | null;
}

export default memo(function GeneratedVisual({
  source,
  messageId,
  conversationId,
  vizState,
  onVizState,
  onSend,
  resolveAsset,
}: GeneratedVisualProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("building");
  const [height, setHeight] = useState(0);
  const lastBeatRef = useRef(Date.now());
  const [foreground, setForeground] = useState(true);
  // Renderer-owned expand/collapse (brief §4). The SAME mounted iframe is
  // never remounted on expand — state, animation position and focus survive.
  const [expanded, setExpanded] = useState(false);

  const vizId = useMemo(() => deriveVisualizeId(messageId, source), [messageId, source]);
  const tooBig = source.length > MAX_VISUALIZE_SOURCE_BYTES;
  // A source with no renderable content once scripts/comments are stripped is
  // malformed — recover it into the readable fallback WITHOUT ever mounting
  // (and executing) the empty sandbox.
  const invalid = useMemo(() => tooBig || isMalformedVisualSource(source), [source, tooBig]);

  // Interaction-reload law (F155): the restored state is captured ONCE at
  // mount. A reactive `vizState?.[vizId]?.data` would change on the FIRST
  // ruke.saveState() → new srcdoc → the iframe RELOADS mid-drag, snapping
  // sliders back to HTML defaults and losing focus/pointer capture — the
  // "controls appear but do not update anything" report.
  const [initial] = useState(() => vizState?.[vizId]);
  const [stateError, setStateError] = useState("");
  // Bounded ready recovery: a remount nonce (iframe `key`) + attempt counter.
  const retryRef = useRef(0);
  const [buildNonce, setBuildNonce] = useState(0);
  const [failReason, setFailReason] = useState("");

  // srcdoc depends on source + id + frozen restored state ONLY — never the
  // live theme, so a theme change posts an update instead of remounting
  // (interaction state survives theme switches and unrelated re-renders).
  const srcdoc = useMemo(() => {
    if (invalid) return "";
    return buildVisualizeDocument({
      source, initialState: initial?.data ?? null, initialStatus: initial?.kind, vizId, themeVars: readThemeVars(),
    });
  }, [invalid, source, initial, vizId]);

  // ── Inbound bridge: bind to THIS iframe + the stable viz id ──────────
  const mountedFrame = !invalid && status !== "failed";
  useEffect(() => {
    const sender = iframeRef.current?.contentWindow;
    if (!mountedFrame || !sender) return;
    const onMessage = (e: MessageEvent) => {
      // Binding law: the sender must be this component's iframe. An opaque
      // sandbox posts with origin "null", so the source check is the real gate.
      if (e.source !== iframeRef.current?.contentWindow) return;
      const msg = parseBridgeMessage(e.data, vizId);
      if (!msg) return;
      switch (msg.type) {
        case "ready":
          // DOMContentLoaded also fires after a generated script fails to
          // parse. Its ready notification must not erase the earlier error.
          setStatus(prev => prev === "failed" ? prev : "ready");
          break;
        case "resize": {
          const h = (msg.payload as { height?: number } | null)?.height;
          if (typeof h === "number" && h > 0 && Number.isSafeInteger(Math.ceil(h))) setHeight(Math.ceil(h));
          break;
        }
        case "saveState":
        case "submit": {
          const data = (msg.payload as { data?: unknown } | null)?.data ?? null;
          const fitted = fitStateData(data);
          if ((data != null && fitted == null) || fitted === STATE_TOO_LARGE) {
            setStateError("This update wasn't shared. Use plain data under " + MAX_STATE_BYTES / 1024 + " KB or paste the full answer into chat.");
            break;
          }
          setStateError("");
          onVizState?.(vizId, {
            kind: msg.type === "submit" ? "submitted" : "saved",
            data: fitted,
            updatedAt: Date.now(),
          });
          break;
        }
        case "sendMessage": {
          const text = (msg.payload as { text?: string } | null)?.text;
          if (typeof text === "string" && text.trim()) onSend?.(text);
          break;
        }
        case "resolveAsset": {
          // Trusted asset (brief refinement §1): image:<url> is fetched through
          // the SSRF-guarded host route; attachment refs resolve locally. Reply
          // with the data URL (or null) — the sandbox never networks.
          const ref = (msg.payload as { ref?: string } | null)?.ref;
          void resolveVisualAssetRef(ref, resolveAsset).then((dataUrl) => {
            if (e.source !== iframeRef.current?.contentWindow) return;
            iframeRef.current?.contentWindow?.postMessage(
              { __ruke: "host", action: "asset", ref: ref ?? null, dataUrl }, "*",
            );
          });
          break;
        }
        case "heartbeat":
          lastBeatRef.current = Date.now();
          break;
        case "error": {
          // Actionable diagnostic (brief §1): keep the sandbox's own error text
          // for debugging; it is never dumped into the conversation.
          const reason = (msg.payload as { message?: string } | null)?.message;
          setFailReason(typeof reason === "string" && reason.trim() ? reason.trim() : "script error");
          setStatus("failed");
          break;
        }
      }
    };
    if (!visualHandlers.size) window.addEventListener("message", routeVisualMessage);
    visualHandlers.set(sender, onMessage);
    return () => {
      visualHandlers.delete(sender);
      if (!visualHandlers.size) window.removeEventListener("message", routeVisualMessage);
    };
  }, [mountedFrame, vizId, buildNonce, onVizState, onSend, resolveAsset]);

  // ── Ready watchdog with bounded recovery ─────────────────────────────
  useEffect(() => {
    if (invalid || status !== "building" || !foreground) return;
    const t = setTimeout(() => {
      if (document.hidden) return;
      if (retryRef.current < MAX_READY_RETRIES) {
        // Transient init race: one bounded remount (same id + frozen state),
        // then a fresh watchdog window. Never loops — the counter is bounded.
        retryRef.current += 1;
        lastBeatRef.current = Date.now();
        setBuildNonce(n => n + 1);
      } else {
        setFailReason("the visual did not finish initializing");
        setStatus(s => (s === "building" ? "failed" : s));
      }
    }, READY_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [invalid, status, buildNonce, foreground]);

  // ── Live theme: re-post on appearance/theme attribute changes ────────
  useEffect(() => {
    if (invalid) return;
    const push = () => {
      const el = iframeRef.current;
      if (el) el.style.colorScheme = hostColorScheme();
      iframeRef.current?.contentWindow?.postMessage(
        { __ruke: "host", action: "theme", vars: readThemeVars() }, "*",
      );
    };
    const obs = new MutationObserver(push);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-density", "data-text-size", "data-reduce-outlines"],
    });
    return () => obs.disconnect();
  }, [invalid]);

  // Page visibility and intersection are independent. Chrome can suspend
  // timers without firing an intersection change when switching tabs.
  useEffect(() => {
    if (invalid || status === "failed") return;
    const el = iframeRef.current;
    if (!el) return;
    let intersects = true;
    let watchdog: number | undefined;
    let previous = Date.now();
    const checkHeartbeat = () => {
      const now = Date.now();
      // Give a sleeping device a fresh window when the host resumes.
      if (document.hidden || now - previous > HEARTBEAT_STALE_MS) {
        lastBeatRef.current = now;
      } else if (now - lastBeatRef.current > HEARTBEAT_STALE_MS) {
        setFailReason("the visual stopped responding");
        setStatus("failed");
      }
      previous = now;
    };
    const sync = () => {
      if (status !== "ready") {
        setForeground(!document.hidden);
        return;
      }
      const active = intersects && !document.hidden && (!document.fullscreenElement || document.fullscreenElement.contains(el));
      lastBeatRef.current = previous = Date.now();
      if (active && watchdog === undefined) watchdog = window.setInterval(checkHeartbeat, 3000);
      if (!active && watchdog !== undefined) {
        window.clearInterval(watchdog);
        watchdog = undefined;
      }
      el.contentWindow?.postMessage({ __ruke: "host", action: "visibility", visible: active }, "*");
    };
    const obs = new IntersectionObserver(entries => {
      intersects = !!entries.at(-1)?.isIntersecting;
      sync();
    });
    document.addEventListener("visibilitychange", sync);
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("pageshow", sync);
    sync();
    obs.observe(el);
    return () => {
      window.clearInterval(watchdog);
      obs.disconnect();
      document.removeEventListener("visibilitychange", sync);
      document.removeEventListener("fullscreenchange", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [invalid, status, buildNonce]);

  // ── Expand / collapse (brief §4): renderer-owned, one implementation ──
  // Browser fullscreen is preferred; the `--expanded` fixed surface is the
  // reliable fallback when fullscreen is unavailable or denied. Neither path
  // remounts the iframe, so interaction/animation state is preserved.
  const toggleExpand = useCallback(() => {
    const stage = stageRef.current;
    if (!expanded) {
      setExpanded(true);
      if (stage && typeof stage.requestFullscreen === "function") {
        // A rejected promise just leaves the fixed-surface fallback in place.
        stage.requestFullscreen().catch(() => {});
      }
    } else {
      setExpanded(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
  }, [expanded]);

  // Keep `expanded` in sync when fullscreen ends by any route (Escape, browser).
  useEffect(() => {
    if (!expanded) return;
    const onFsChange = () => { if (!document.fullscreenElement) setExpanded(false); };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [expanded]);

  // Escape collapses the focused view (keyboard accessibility).
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExpanded(false);
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  useEffect(() => {
    if (status === "failed") console.warn("[generated-visual] render failed", { vizId, reason: failReason || "unknown" });
  }, [status, vizId, failReason]);

  if (tooBig) {
    return <VisualFallback vizId={vizId} reason="This visual is too large to render safely." />;
  }
  if (invalid) {
    return <VisualFallback vizId={vizId} reason="This visual came through empty and could not be rendered." />;
  }
  if (status === "failed") {
    // Actionable diagnostic (brief §1): the failure reason is recorded on the
    // fallback element and logged for debugging — never shown as prose.
    return <VisualFallback vizId={vizId} reason="This visual could not be rendered." diagnostic={failReason}
      onRetry={() => {
        setFailReason("");
        setBuildNonce(n => n + 1);
        setStatus("building");
      }} />;
  }

  return (
    <div
      className="gen-visual"
      data-testid="generated-visual"
      data-viz-id={vizId}
      data-conversation={conversationId ?? undefined}
      data-expanded={expanded || undefined}
    >
      {status === "building" && (
        <div className="gen-visual-building" aria-live="polite">Preparing visual…</div>
      )}
      <div
        ref={stageRef}
        className={"gen-visual-stage" + (expanded ? " gen-visual-stage--expanded" : "")}
      >
        <iframe
          key={buildNonce}
          ref={iframeRef}
          title="Generated visual"
          sandbox="allow-scripts"
          srcDoc={srcdoc}
          scrolling="no"
          onError={() => { setFailReason("the frame failed to load"); setStatus("failed"); }}
          style={{
            display: "block",
            width: "100%",
            height: height > 0 ? height + "px" : "0px",
            border: "none",
            // Fallback law (brief §2): if a browser still paints an opaque
            // canvas over `transparent`, the exact COMPUTED conversation
            // background shows through — never a hardcoded black/white.
            background: "transparent",
            backgroundColor: hostBackground(),
            // The host root's USED scheme, not "light dark" auto — auto resolves
            // to the OS preference, which disagreed with the dark embedded root
            // and painted the opaque white canvas.
            colorScheme: hostColorScheme(),
          }}
        />
        <button
          type="button"
          className="gen-visual-expand"
          onClick={toggleExpand}
          aria-expanded={expanded}
          aria-label={expanded ? "Collapse visual" : "Expand visual"}
          title={expanded ? "Collapse" : "Expand"}
        >
          {expanded ? <CollapseIcon /> : <ExpandIcon />}
        </button>
      </div>
      {stateError ? <div role="alert" className="gen-visual-fallback-note">{stateError}</div> :
        vizState?.[vizId]?.kind === "submitted" &&
          <div role="status" className="gen-visual-fallback-note">Submitted to this conversation</div>}
    </div>
  );
});

/** Two diagonal arrows pointing outward — expand (brief §4 icon direction). */
function ExpandIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <line x1="14" y1="10" x2="20" y2="4" />
      <polyline points="14 4 20 4 20 10" />
      <line x1="10" y1="14" x2="4" y2="20" />
      <polyline points="10 20 4 20 4 14" />
    </svg>
  );
}

/** Two diagonal arrows pointing inward — collapse (brief §4 icon direction). */
function CollapseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <line x1="20" y1="4" x2="14" y2="10" />
      <polyline points="20 10 14 10 14 4" />
      <line x1="4" y1="20" x2="10" y2="14" />
      <polyline points="4 14 10 14 10 20" />
    </svg>
  );
}

/**
 * Readable fallback: a short honest note ONLY (F155). The raw implementation
 * source is NEVER dumped into the conversation — a failed visual must not
 * leak its markup/scripts as visible text. The surrounding response stays.
 */
function VisualFallback({ vizId, reason, diagnostic, onRetry }: { vizId: string; reason: string; diagnostic?: string; onRetry?: () => void }) {
  return (
    <div
      className="gen-visual-fallback"
      data-testid="generated-visual-fallback"
      data-viz-id={vizId}
      data-failure-reason={diagnostic || undefined}
    >
      <p className="gen-visual-fallback-note">{reason}</p>
      {onRetry && <button type="button" onClick={onRetry}>Retry visual</button>}
    </div>
  );
}
