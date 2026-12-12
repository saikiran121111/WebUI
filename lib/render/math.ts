/**
 * Math plugin bundle. Dynamically imported only when a message actually
 * contains TeX delimiters, so KaTeX never costs anything on plain messages.
 */
import "katex/dist/katex.min.css";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import type { Root, Nodes } from "mdast";
import type { State, Tokenizer } from "micromark-util-types";
import type { Processor } from "unified";
import type {} from "micromark-extension-math";
import type {} from "remark-parse";

// Math flow fences treat the opening line as metadata and accept EOF as
// a closer. Use the Markdown text phase instead: blocks (including code,
// headings and HTML) have already been separated, even on a partial stream.
const dollar = 36, slash = 92, backtick = 96;
const openParen = 40, closeParen = 41, openBracket = 91, closeBracket = 93;
const tokenize: Tokenizer = function (effects, ok, nok) {
  let dollars = false;
  let display = false;
  let escaped = false;
  let padded = false;

  const finish: State = code => {
    effects.consume(code);
    effects.exit("mathTextData");
    effects.exit("mathText");
    return ok;
  };
  const body: State = code => {
    if (code === null || code === backtick) return nok(code);
    if (code <= -3) {
      if (!display) return nok(code);
      // Micromark needs a separate event per line to join Markdown chunks.
      effects.exit("mathTextData");
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      escaped = false;
      return next => {
        effects.enter("mathTextData");
        return body(next);
      };
    }
    if (escaped) {
      escaped = false;
      if (!dollars && code === (display ? closeBracket : closeParen)) return finish(code);
      if (code === openBracket || code === openParen) return nok(code);
    } else if (code === slash) {
      escaped = true;
    } else if (code === dollar && dollars) {
      if (!display) {
        // A price followed by a new opener ("$5 and $x$") is prose.
        if (!padded && this.previous === 32) return nok(code);
        return finish(code);
      }
      effects.consume(code);
      return next => next === dollar ? finish(next) : nok(next);
    }
    effects.consume(code);
    return body;
  };
  return first => {
    dollars = first === dollar;
    // Never reinterpret the second dollar of an incomplete display as
    // a new inline opener while its last delimiter is still arriving.
    if (dollars && this.previous === dollar && this.events.at(-1)?.[1].type === "data") return nok(first);
    effects.enter("mathText");
    effects.enter("mathTextData");
    effects.consume(first);
    return second => {
      if (dollars && second !== dollar) {
        padded = second === 32;
        return body(second);
      }
      if (!dollars && second !== openParen && second !== openBracket) return nok(second);
      display = second === dollar || second === openBracket;
      effects.consume(second);
      return body;
    };
  };
};

function boundedMath(this: Processor) {
  const extensions = this.data().micromarkExtensions ??= [];
  extensions.push({
    disable: { null: ["mathFlow", "mathText"] },
    text: { [dollar]: { tokenize }, [slash]: { tokenize } },
  });
  function format(node: Nodes) {
    if ("children" in node) node.children.forEach(format);
    if (node.type !== "inlineMath") return;
    const display = node.value.startsWith("$$") || node.value.startsWith("\\[");
    const width = display || node.value.startsWith("\\(") ? 2 : 1;
    node.value = node.value.slice(width, -width).trim();
    node.data = {
      hName: "code",
      hProperties: { className: [display ? "math-display" : "math-inline"] },
      hChildren: [{ type: "text", value: node.value }],
    };
  }
  return (tree: Root) => format(tree);
}

export function mathPlugins(): {
  remarkPlugins: unknown[];
  rehypePlugins: unknown[];
} {
  return {
    remarkPlugins: [remarkMath, boundedMath],
    // Each entry is a unified plugin tuple [plugin, options]. Passing the
    // options as a separate array entry makes unified treat it as a preset
    // with neither plugins nor settings and throw "empty preset".
    rehypePlugins: [[rehypeKatex, { throwOnError: false, errorColor: "#e0a3a3", strict: "ignore" }]],
  };
}

export { containsMath } from "./mathDetect";
