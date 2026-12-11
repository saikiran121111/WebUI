"use client";
/**
 * Fence routing — extracted from MarkdownRenderer.tsx so that file stays
 * under 300 lines.  The 2026-12-09 cleanup removed every dedicated studio
 * viewer (HTML/chart/mermaid/widget/PDF/Word/PowerPoint/Excel/Power BI/
 * resume + retired 3D/CAD/anatomy): ALL fences, retired ones included,
 * now route to the plain CodeBlock, which shows the escaped source with
 * highlighting and copy — no preview iframe, no viewer bundle.
 */
import { isValidElement, useContext, type ReactNode } from "react";
import { looksLikeTree, looksLikeTreeStart } from "../../lib/render/treeParse";
import { VISUALIZE_FENCE } from "../../lib/render/visualize";
import { RenderContext } from "../MarkdownRenderer";
import CodeBlock from "./CodeBlock";
import GeneratedVisual from "./GeneratedVisual";
import TreeBlock from "./TreeBlock";

/**
 * Reads the fence language from the child's className, flattens the text
 * content, and renders it.  The reserved ```visualize fence mounts the
 * universal sandboxed renderer; box-drawing trees inside ```code keep their
 * TreeBlock view; everything else is a plain code block.
 */
export default function FenceRouter({ children }: { children?: ReactNode }) {
  const {
    streaming, allowInteractive,
    messageId, conversationId, vizState, onVizState, onSend, resolveAsset,
  } = useContext(RenderContext);

  // react-markdown renders the inner <code> through our own override, so
  // the child's type is that component — not the string "code".
  const codeChild = findCodeChild(children);
  if (!codeChild) return <pre className="md-pre">{children}</pre>;

  const childProps = codeChild.props as { className?: string; children?: ReactNode };
  const language = extractLanguage(childProps.className);
  const source = flattenText(childProps.children).replace(/\n$/, "");

  // --- Generated visual (universal sandboxed renderer) -------------------
  if (language === VISUALIZE_FENCE) {
    return (
      <GeneratedVisual
        source={source}
        messageId={messageId ?? ""}
        conversationId={conversationId}
        vizState={vizState}
        onVizState={onVizState}
        onSend={onSend}
        resolveAsset={resolveAsset}
      />
    );
  }

  // --- Box-drawing trees -------------------------------------------------
  const treeSource = streaming
    ? looksLikeTree(source) || looksLikeTreeStart(source)
    : looksLikeTree(source);
  if (allowInteractive && treeSource) return <TreeBlock source={source} />;

  return <CodeBlock code={source} lang={language} streaming={streaming} />;
}

/* ── helpers ──────────────────────────────────────────────────────────── */

function findCodeChild(children: ReactNode | undefined) {
  if (children == null) return null;
  // react-markdown renders the inner <code> through our own override,
  // so the child type is that component — not the string "code".
  const isCode = (child: ReactNode) =>
    isValidElement(child) && (
      (child.type === "code") ||
      (typeof child.type === "function" && (child.type as any).name !== "MarkdownTable")
    );
  if (Array.isArray(children)) return children.find(isCode);
  return isCode(children) ? children : null;
}

export function extractLanguage(className?: string): string {
  const match = /language-([^\s]+)/.exec(className ?? "");
  return match ? match[1] : "";
}

export function flattenText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join("");
  if (isValidElement(node)) return flattenText((node.props as { children?: ReactNode }).children);
  return "";
}
