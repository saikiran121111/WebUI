/**
 * Visual-quality brief (2026-12-10) §3 — image DISCOVERY: an image-URL
 * resolver alone is not an image search tool. These vectors pin the chain
 * that makes retrieved web images discoverable:
 *
 *   collector rules (universal-extractor.collectPageImages)
 *     → direct-tier output (TierOutput.images)
 *     → packet (EvidencePacket.images)
 *     → read_page envelope `images` list (pinned in web-tools.test.ts).
 *
 * Laws: real URLs only (never synthesized), absolute http(s), deduped,
 * capped; honest absence on legacy cache replay / non-HTML / parse failure.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { collectPageImages } from "@/lib/web-search/universal-extractor";
import { extractUrl } from "@/lib/web-search/extractor";
import { getCachedPage } from "@/lib/web-search/cache";
import { fetchPage } from "@/lib/web-search/net";
import type { RankedResult } from "@/lib/web-search/types";

vi.mock("@/lib/web-search/net", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as Record<string, unknown>),
    fetchPage: vi.fn(),
    fetchWithLinkPreviewBots: vi.fn(async () => null),
    fetchUrl: vi.fn(async () => null),
  };
});
vi.mock("@/lib/web-search/cache", () => ({
  getCachedPage: vi.fn(() => null),
  putCachedPage: vi.fn(),
}));
vi.mock("@/lib/web-search/agentBrowser", () => ({
  extractPageInOnePass: vi.fn(async () => ({
    ok: false,
    status: 0,
    error: "test pool disabled",
  })),
}));

const BASE = "https://site.example/article";

describe("collectPageImages", () => {
  it("share images come first, then content images in document order; relatives resolve", () => {
    const html = `<html><head>
      <meta property="og:image" content="https://cdn.example/hero.jpg">
      <meta name="twitter:image" content="https://cdn.example/tweet.png">
    </head><body>
      <img src="/img/platters.jpg" alt="HDD platters">
      <img src="https://cdn.example/nands.jpg">
      <img data-src="/img/cells.webp">
    </body></html>`;
    expect(collectPageImages(html, BASE)).toEqual([
      "https://cdn.example/hero.jpg",
      "https://cdn.example/tweet.png",
      "https://site.example/img/platters.jpg",
      "https://cdn.example/nands.jpg",
      "https://site.example/img/cells.webp",
    ]);
  });

  it("skips data URLs, non-http schemes and 1px tracking pixels; dedupes fragments", () => {
    const html = `<body>
      <img src="data:image/gif;base64,AAAA">
      <img src="ftp://x.example/a.png">
      <img src="/pixel.gif" width="1" height="1">
      <img src="https://cdn.example/a.jpg">
      <img src="https://cdn.example/a.jpg#frag">
    </body>`;
    expect(collectPageImages(html, BASE)).toEqual(["https://cdn.example/a.jpg"]);
  });

  it("caps at the bounded count", () => {
    const imgs = Array.from(
      { length: 12 },
      (_, i) => `<img src="https://cdn.example/${i}.jpg">`,
    ).join("");
    expect(collectPageImages(`<body>${imgs}</body>`, BASE)).toHaveLength(8);
  });

  it("preserves lazy and responsive images ahead of navigation icons", () => {
    const html = '<nav><img src="/logo.png"></nav><main>' +
      '<img src="data:image/gif;base64,AA" data-src="panel.jpg">' +
      '<img srcset="small.jpg 320w, large.jpg 960w"></main>';
    expect(collectPageImages(html, BASE, 2)).toEqual([
      "https://site.example/panel.jpg", "https://site.example/large.jpg",
    ]);
  });

  it("an image-free or malformed page honestly yields none", () => {
    expect(collectPageImages("<body><p>text only</p></body>", BASE)).toEqual([]);
    expect(collectPageImages("", BASE)).toEqual([]);
  });
});

/* ── extractUrl wiring: the direct HTML tier carries the images ────────── */

const page = (over: Record<string, unknown>) => ({
  ok: true,
  status: 200,
  contentType: "text/html; charset=utf-8",
  resolvedUrl: "",
  ...over,
});

const result = (over: Partial<RankedResult>): RankedResult =>
  ({
    canonical: "https://site.example/a",
    url: "https://site.example/a",
    title: "Storage Article",
    snippet: "",
    domain: "site.example",
    publishedDate: "",
    engine: "test",
    rrf: 1,
    engines: ["test"],
    engineRanks: {},
    origin: "serp",
    ...over,
  } as RankedResult);

describe("extractUrl image wiring", () => {
  beforeEach(() => {
    vi.mocked(fetchPage).mockReset();
    vi.mocked(getCachedPage).mockReset();
    vi.mocked(getCachedPage).mockReturnValue(null);
  });

  it("a direct HTML read carries the page's real image URLs into the packet", async () => {
    const body =
      `<html><head><meta property="og:image" content="https://cdn.example/hero.jpg"></head>` +
      `<body><p>${"Comparing storage media in detail. ".repeat(30)}</p>` +
      `<img src="/img/inside.jpg"></body></html>`;
    vi.mocked(fetchPage).mockResolvedValue(page({ body }) as never);
    const packet = await extractUrl(result({}));
    expect(packet.classification).toBe("SUCCESS_DIRECT");
    expect(packet.images).toEqual([
      "https://cdn.example/hero.jpg",
      "https://site.example/img/inside.jpg",
    ]);
  });

  it("retains direct-tier image references when the page is read again", async () => {
    const images = ["https://cdn.example/photo.jpg"];
    vi.mocked(getCachedPage).mockReturnValue({
      extracted: "Cached body text ".repeat(40), tier: "direct", images,
    });
    expect((await extractUrl(result({}))).images).toEqual(images);
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("a legacy cache entry without images has none on replay", async () => {
    vi.mocked(getCachedPage).mockReturnValue({
      extracted: "Cached body text ".repeat(40),
      tier: "direct",
    } as never);
    const packet = await extractUrl(result({}));
    expect(packet.images).toBeUndefined();
  });

  it("an image-free HTML page carries no images key (never guessed)", async () => {
    const body = `<html><body><p>${"No images here at all. ".repeat(30)}</p></body></html>`;
    vi.mocked(fetchPage).mockResolvedValue(page({ body }) as never);
    const packet = await extractUrl(result({}));
    expect(packet.images).toBeUndefined();
  });
});
