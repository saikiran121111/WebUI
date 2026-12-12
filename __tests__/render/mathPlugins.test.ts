import { describe, expect, it } from "vitest";
import { mathPlugins } from "../../lib/render/math";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";

function render(source: string) {
  return renderToStaticMarkup(createElement(Markdown, { children: source, ...mathPlugins() } as Parameters<typeof Markdown>[0]));
}

describe("math boundaries", () => {
  const matrix = String.raw`\begin{pmatrix}a & b \\ c & d\end{pmatrix}`;
  const next = '\n## Next\n\nProse\n\n```visualize\n<div>ok</div>\n```\n\n~~~js\nconst x = "$$";\n~~~';

  it.each(["$$%s$$", "$$\n%s$$", "$$%s\n$$", "$$\n%s\n$$", "\\[%s\\]"])(
    "typesets a display matrix with %s and preserves following Markdown", delimiters => {
      const html = render(delimiters.replace("%s", matrix) + next);
      expect(html).toContain('class="katex-display"');
      expect(html).toContain("mtable");
      expect(html).toContain("<h2>Next</h2>");
      expect(html).toContain('class="language-visualize"');
      expect(html).toContain('class="language-js"');
    },
  );

  it("isolates invalid and truncated expressions at every prefix", () => {
    const source = "$$\n" + matrix + "\n$$";
    for (let i = 1; i < source.length; i++) {
      const html = render("$x$\n\n" + source.slice(0, i) + next);
      expect(html).toContain("<h2>Next</h2>");
      expect(html).toContain('class="language-visualize"');
      expect(html).toContain('class="language-js"');
    }
    expect(render("$$\\frac{1}{$$" + next)).toContain("katex-error");
  });

  it("preserves code, escaped dollars and inline notation", () => {
    const html = render("\\(x_i^2\\) and $y$ and \\$5. `\\(literal\\)`\n\n~~~html\n$$\n\\[raw\\]\n~~~");
    expect(html.match(/class="katex"/g)).toHaveLength(2);
    expect(html).not.toContain("katex-display");
    expect(html).toContain("<code>\\(literal\\)</code>");
    expect(html).toContain("$$\n\\[raw\\]");
  });

  it("does not reinterpret half a double delimiter or a price as inline math", () => {
    expect(render("$$x$")).not.toContain("katex");
    const html = render("$5 and $x$ plus $ y $ and $\\text{\\$}3$");
    expect(html).toContain("$5 and ");
    expect(html.match(/class="katex"/g)).toHaveLength(3);
  });
});

// Regression: rehypePlugins used to return a flat [plugin, options] pair, so
// react-markdown passed the options object to unified as a standalone entry.
// unified treated it as a preset with neither plugins nor settings and threw
// "Expected usable value but received an empty preset".
describe("mathPlugins", () => {
  it("remark entries are plugin functions", () => {
    for (const plugin of mathPlugins().remarkPlugins) {
      expect(typeof plugin).toBe("function");
    }
  });

  it("rehype entries are unified-valid: a function or a [function, options] tuple", () => {
    for (const entry of mathPlugins().rehypePlugins) {
      if (Array.isArray(entry)) {
        expect(typeof entry[0]).toBe("function");
        expect(typeof entry[1]).toBe("object");
      } else {
        expect(typeof entry).toBe("function");
      }
    }
  });
});
