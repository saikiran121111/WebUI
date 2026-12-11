/**
 * Trusted visual-asset retrieval (brief refinement §1).
 * POST {url} -> {dataUrl} | {error}.
 *
 * The host calls this on its own origin when a ```visualize sandbox requests an
 * `image:<url>` asset; the response is a `data:` URL the bridge sets on the
 * element. The sandbox itself never networks. Retrieval is SSRF-guarded,
 * image-only, redirect-bounded and size-capped in lib/web-search/visual-asset.
 */
import { NextRequest, NextResponse } from "next/server";
import { fetchVisualAsset } from "../../../lib/web-search/visual-asset";
import { childLogger } from "../../../lib/server/logger";

const log = childLogger("api/visual-asset");

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const url = typeof body === "object" && body !== null ? (body as { url?: unknown }).url : undefined;
  if (typeof url !== "string" || !url.trim()) {
    return NextResponse.json({ error: "url required" }, { status: 400 });
  }
  const dataUrl = await fetchVisualAsset(url.trim());
  if (!dataUrl) {
    // Unsafe, non-image, over budget, or unreachable — an honest 404, never a
    // silent placeholder or an invented image.
    log.info({ host: safeHost(url) }, "visual asset unavailable");
    return NextResponse.json({ error: "asset unavailable" }, { status: 404 });
  }
  return NextResponse.json({ dataUrl });
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}