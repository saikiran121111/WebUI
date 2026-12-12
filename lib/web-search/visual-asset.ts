/**
 * Server-side retrieval of a trusted visual asset (brief refinement §1).
 *
 * Lets a generated visual display an actual RETRIEVED web image. The sandbox
 * NEVER networks (CSP `connect-src 'none'`, opaque origin); the HOST calls this
 * on its own origin and delivers the image to the iframe as a `data:` URL.
 *
 * Reuses the existing retrieval infrastructure:
 *   - `ssrf.ts` `isSafeUrlWithDns` (DNS-aware SSRF guard at entry and on redirects)
 *     (every redirect hop must stay public) — no private/link-local/metadata
 *     targets, no DNS-rebinding, no credentials in URLs.
 *   - `net.ts` `readBounded` (binary `sink`) — the body is capped at
 *     MAX_VISUAL_ASSET_BYTES, so a huge or endless image can't exhaust memory.
 * Content-type must be `image/*`. Redirects are followed manually and bounded.
 *
 * Caching: the existing page cache is text/page-oriented, so a small bounded
 * in-memory cache (per server process) avoids re-fetching the same image within
 * a session. It is an optimization, never a dependency.
 */
import { isSafeUrlWithDns } from "./ssrf";
import { readBounded } from "./net";

/** Hard ceiling on one retrieved image (bytes read off the wire). */
export const MAX_VISUAL_ASSET_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 15_000;
const CACHE_TTL_MS = 15 * 60_000;
const CACHE_MAX_ENTRIES = 64;

const cache = new Map<string, { dataUrl: string; expires: number }>();

/** Test/ops seam: drop the session cache. */
export function clearVisualAssetCache(): void {
  cache.clear();
}

/**
 * Fetch a public image URL and return it as a `data:` URL, or null when the
 * URL is unsafe, not an image, over budget, or unreachable. Every redirect hop
 * is revalidated; the body is read with a hard byte cap.
 */
export async function fetchVisualAsset(url: string): Promise<string | null> {
  if (typeof url !== "string" || !url.trim()) return null;
  const hit = cache.get(url);
  if (hit && hit.expires > Date.now()) return hit.dataUrl;

  // DNS-aware SSRF entry guard (blocks private/link-local/metadata + rebinding).
  if (!(await isSafeUrlWithDns(url))) return null;

  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Response;
    try {
      res = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { accept: "image/*" },
      });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return null;
      let next: string;
      try {
        next = new URL(loc, current).href;
      } catch {
        return null;
      }
      if (!(await isSafeUrlWithDns(next))) return null;
      current = next;
      continue;
    }
    if (!res.ok || !res.body) return null;
    // Declared over budget → refuse outright (readBounded below is the wire cap
    // safety net; this avoids delivering a silently truncated image).
    const declared = res.headers.get("content-length");
    if (declared && Number(declared) > MAX_VISUAL_ASSET_BYTES) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!type.startsWith("image/")) return null;
    const encoding = (res.headers.get("content-encoding") ?? "").toLowerCase();
    const sink: { bytes?: Uint8Array } = {};
    try {
      // readBounded returns a prefix. Probe one byte beyond the limit so
      // chunked responses cannot be presented as complete images.
      await readBounded(res.body, MAX_VISUAL_ASSET_BYTES + 1, encoding.includes("gzip"), sink);
    } catch {
      return null;
    }
    const bytes = sink.bytes;
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_VISUAL_ASSET_BYTES) return null;
    const dataUrl = `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
    if (cache.size >= CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(url, { dataUrl, expires: Date.now() + CACHE_TTL_MS });
    return dataUrl;
  }
  return null;
}
