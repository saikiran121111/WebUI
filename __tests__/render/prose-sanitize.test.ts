import { describe, it, expect } from "vitest";
import { stripOrphanScriptRegions } from "../../lib/render/prose-sanitize";

/*
 * Orphan-script prose law (brief 2026-12-11 §2).  CommonMark splits an
 * out-of-fence `<script>` block containing a blank line into html_block +
 * paragraph + html_block; react-markdown skips the tag nodes but renders the
 * JS body paragraph as prose.  The plugin splices the whole REGION
 * (opener…closer) out of mdast structurally.  Tests build the exact mdast
 * shapes the parser produces for those inputs.
 */

interface Node { type: string; value?: string; lang?: string; children?: Node[] }
function html(value: string): Node { return { type: "html", value }; }
function para(value: string): Node { return { type: "paragraph", children: [{ type: "text", value }] }; }
function code(value: string): Node { return { type: "code", lang: "js", value }; }
function tree(...children: Node[]) { return { type: "root", children }; }
function types(t: { children: Node[] }) { return t.children.map(c => c.type); }
// The exported plugin is a unified factory; the transformer mutates in place.
const strip = stripOrphanScriptRegions();

describe("stripOrphanScriptRegions", () => {
  it("removes a blank-line-split <script> region including its JS body paragraph", () => {
    const t = tree(
      para("before"),
      html("<script>"),
      para("var x = 1;\n\ndocument.write(x);"),
      html("</script>"),
      para("after"),
    );
    strip(t);
    expect(types(t)).toEqual(["paragraph", "paragraph"]);
    expect(JSON.stringify(t)).not.toContain("document.write");
  });

  it("removes a <style> region the same way", () => {
    const t = tree(
      html("<style>"),
      para("body { color: red; }"),
      html("</style>"),
      para("prose"),
    );
    strip(t);
    expect(types(t)).toEqual(["paragraph"]);
    expect(JSON.stringify(t)).not.toContain("color: red");
  });

  it("drops a stray opener alone while keeping surrounding prose", () => {
    const t = tree(para("a"), html("<script>"), para("b"));
    strip(t);
    expect(types(t)).toEqual(["paragraph", "paragraph"]);
  });

  it("never touches fenced code (legitimate code examples stay)", () => {
    const t = tree(code("<script>alert(1)</script>"), para("text"));
    strip(t);
    expect(types(t)).toEqual(["code", "paragraph"]);
    expect(t.children[0]).toMatchObject({ value: "<script>alert(1)</script>" });
  });

  it("keeps ordinary HTML blocks and comments", () => {
    const t = tree(html("<!-- note -->"), html("<div>"), para("x"), html("</div>"));
    strip(t);
    expect(types(t)).toEqual(["html", "html", "paragraph", "html"]);
  });

  it("matches the closer case-insensitively and with trailing whitespace", () => {
    const t = tree(html("<SCRIPT>"), para("evil()"), html("</ScRiPt>  "));
    strip(t);
    expect(types(t)).toEqual([]);
  });

  it("removes multiple consecutive regions", () => {
    const t = tree(
      html("<script>"), para("one()"), html("</script>"),
      html("<script>"), para("two()"), html("</script>"),
      para("done"),
    );
    strip(t);
    expect(types(t)).toEqual(["paragraph"]);
  });

  it("walks nested containers (blockquotes/lists)", () => {
    const quote = {
      type: "blockquote",
      children: [html("<style>"), para(".x{}"), html("</style>"), para("kept")],
    };
    const t = tree(quote);
    strip(t);
    expect(types(quote)).toEqual(["paragraph"]);
  });
});
