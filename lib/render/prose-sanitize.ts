/**
 * Orphaned-script prose law (brief 2026-12-11 §2).
 *
 * A ```visualize fence is the ONLY supported visualization boundary, and its
 * scripts run sandboxed. When a model emits an OUT-OF-FENCE `<script>` block
 * with a blank line inside it, CommonMark splits it into an HTML block
 * (`<script>`), a normal paragraph (the JavaScript body), and another HTML
 * block (`</script>`). react-markdown skips the tag nodes but renders the
 * body paragraph as ordinary prose — raw implementation source leaking into
 * the conversation text.
 *
 * This remark plugin removes those orphaned `<script>`/`<style>` REGIONS
 * structurally: an opening HTML block through its matching closing HTML
 * block. It is not keyword suppression and it never touches code fences
 * (`code` nodes render as escaped, copyable source — legitimate examples are
 * preserved), inline single-node raw tags (already skipped whole by
 * CommonMark), or the sandbox itself.
 */

interface BlockNode {
  type: string;
  value?: string;
  children?: BlockNode[];
}

const OPEN_RE = /^\s*<(script|style)\b/i;

function closeRe(tag: string): RegExp {
  return new RegExp("^\\s*</" + tag + "\\s*>", "i");
}

/**
 * Remark plugin FACTORY (unified contract: `plugin(options)` returns the
 * transformer; live-verified 2026-12-11 — calling the transformer directly as
 * the plugin passes `undefined` as `tree` and crashes on `node.children`).
 * The transformer mutates the mdast tree in place, dropping orphan regions.
 */
export function stripOrphanScriptRegions(): (tree: { children: BlockNode[] }) => void {
  return function transformer(tree: { children: BlockNode[] }): void {
    walk(tree as BlockNode);
  };
}

function walk(node: BlockNode): void {
  const kids = node.children;
  if (!kids) return;
  for (const kid of kids) walk(kid);
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i];
    if (n.type !== "html") continue;
    // Some answers emit a standalone asset tag alongside a Markdown
    // caption. Convert only its public URL and plain alt text. Never pass
    // attributes, events or raw HTML through to React.
    if (/^\s*<img\s+[^<>]*>\s*$/i.test(n.value ?? "")) {
      const attrs = new Map(Array.from(n.value!.matchAll(/\s+([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
        m => [m[1].toLowerCase(), m[2] ?? m[3]]));
      const url = (attrs.get("data-asset") || attrs.get("src"))?.replace(/^image:/, "");
      if (url && /^https?:\/\//i.test(url)) {
        kids[i] = { type: "image", url: url.replace(/&amp;/g, "&"), alt: attrs.get("alt") ?? "" } as BlockNode;
        continue;
      }
    }
    const m = OPEN_RE.exec(n.value ?? "");
    if (!m) continue;
    const tag = m[1].toLowerCase();
    let close = -1;
    for (let j = i + 1; j < kids.length; j++) {
      if (kids[j].type === "html" && closeRe(tag).test(kids[j].value ?? "")) {
        close = j;
        break;
      }
    }
    if (close >= 0) kids.splice(i, close - i + 1); // opener…closer region
    else kids.splice(i, 1); // stray opener alone; surrounding prose stays
    i--; // rescan this index for another region behind it
  }
}
