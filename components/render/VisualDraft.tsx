"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  MAX_VISUALIZE_SOURCE_BYTES, VISUALIZE_BASE_CSS, VISUALIZE_CSP, VISUALIZE_STYLE_CSS,
} from "../../lib/render/visualize";
import { readThemeVars } from "./GeneratedVisual";

// The draft never receives the interaction bridge, assets or conversation
// state. Only this trusted script can execute. Parse into an inert template
// inside the opaque frame, never in the host document.
const DRAW = String.raw`
let previous = "";
addEventListener("message", e => {
  if (e.source !== parent || typeof e.data?.draft !== "string") return;
  const t = document.createElement("template");
  t.innerHTML = e.data.draft;
  t.content.querySelectorAll("script,meta,link,base,iframe,object,embed,template,animate,animateMotion,animateTransform,set").forEach(n => n.remove());
  for (const el of t.content.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name) || ["src","srcset","autofocus","nonce"].includes(attr.name) ||
          (attr.localName === "href" && !attr.value.startsWith("#"))) el.removeAttributeNode(attr);
    }
  }
  const html = t.innerHTML;
  if (html === previous) return;
  previous = html;
  document.body.replaceChildren(t.content);
  reportSize();
});
function reportSize() {
  const content = document.body.innerText.trim() || document.querySelector("svg :is(path,circle,rect,line,polygon,ellipse,polyline,use)");
  parent.postMessage({draftHeight:content ? Math.max(document.body.scrollHeight,document.body.offsetHeight) : 0}, "*");
}
new ResizeObserver(reportSize).observe(document.body);
`;

export default function VisualDraft({ source }: { source: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [height, setHeight] = useState(0);
  const latest = useRef("");
  const doc = useMemo(() => {
    const nonce = crypto.getRandomValues(new Uint32Array(4)).join("");
    const policy = VISUALIZE_CSP.replace("script-src 'unsafe-inline'", "script-src 'nonce-" + nonce + "'");
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">
      <style>:root{${readThemeVars()}}${VISUALIZE_BASE_CSS}${VISUALIZE_STYLE_CSS}
      body{margin:0;padding:var(--viz-pad)}*{animation:none!important;transition:none!important}</style>
      <body inert><script nonce="${nonce}">${DRAW}</script>`;
  }, []);
  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const h = e.data?.draftHeight;
      if (Number.isSafeInteger(h) && h >= 0) setHeight(h);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  useEffect(() => { latest.current = source; }, [source]);
  useEffect(() => {
    if (!ready) return;
    let last = "", previousSource = "";
    const paint = () => {
      const raw = latest.current;
      if (raw === previousSource || raw.length > MAX_VISUALIZE_SOURCE_BYTES || document.hidden) return;
      previousSource = raw;
      // Publish complete tag boundaries only. Don't redraw the same scene
      // as the script that will eventually drive it streams in.
      const markup = raw.replace(/<script\b[\s\S]*?(?:<\/script\s*>|$)/gi, "")
        .replace(/<style\b[^>]*>[^<]*$/i, "");
      const draft = markup.slice(0, markup.lastIndexOf(">") + 1);
      if (draft === last) return;
      last = draft;
      frame.current?.contentWindow?.postMessage({ draft }, "*");
    };
    paint();
    const timer = window.setInterval(paint, 300);
    return () => clearInterval(timer);
  }, [ready]);
  return (
    <div className="gen-visual" aria-busy="true">
      <iframe ref={frame} title="Drawing visual" sandbox="allow-scripts" srcDoc={doc}
        aria-hidden="true" tabIndex={-1} onLoad={() => setReady(true)}
        style={{ width: "100%", height, border: 0, display: "block", pointerEvents: "none" }} />
      <div className="gen-visual-building" role="status">
        {/<script\b/i.test(source) ? "Building interactions…" : "Drawing visual…"}
      </div>
    </div>
  );
}
