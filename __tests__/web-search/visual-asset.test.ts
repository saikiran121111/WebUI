import { describe, it, expect, afterEach, vi } from "vitest";
import { fetchVisualAsset, clearVisualAssetCache, MAX_VISUAL_ASSET_BYTES } from "@/lib/web-search/visual-asset";

// A literal PUBLIC IP — isSafeUrlWithDns skips DNS for IP literals and
// classifies it public, so no real network/DNS is consulted in these tests.
const PUBLIC = "http://93.184.216.34";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3]);

function imageResponse(bytes: Uint8Array = PNG, type = "image/png", headers: Record<string, string> = {}): Response {
  // slice().buffer is a fresh ArrayBuffer — a BodyInit-safe, exact-copy body.
  return new Response(bytes.slice().buffer, { status: 200, headers: { "content-type": type, ...headers } });
}

function mockFetch(impl: (url: string) => Response | Promise<Response>) {
  const fn = vi.fn(async (url: string) => impl(url));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearVisualAssetCache();
});

describe("fetchVisualAsset SSRF gate", () => {
  it("refuses loopback, private and cloud-metadata URLs without fetching", async () => {
    const fn = mockFetch(() => imageResponse());
    for (const bad of [
      "http://127.0.0.1/x.png",
      "http://localhost/x.png",
      "http://10.0.0.5/x.png",
      "http://192.168.1.1/x.png",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/x.png",
    ]) {
      expect(await fetchVisualAsset(bad), bad).toBeNull();
    }
    expect(fn).not.toHaveBeenCalled(); // the guard rejects before any dial
  });

  it("refuses non-http(s) schemes and embedded credentials", async () => {
    const fn = mockFetch(() => imageResponse());
    expect(await fetchVisualAsset("ftp://93.184.216.34/x.png")).toBeNull();
    expect(await fetchVisualAsset("http://user:pass@93.184.216.34/x.png")).toBeNull();
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("fetchVisualAsset retrieval", () => {
  it("returns a data URL for a public image", async () => {
    mockFetch(() => imageResponse());
    const dataUrl = await fetchVisualAsset(PUBLIC + "/cat.png");
    expect(dataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it("refuses a non-image content-type", async () => {
    mockFetch(() => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
    expect(await fetchVisualAsset(PUBLIC + "/page.png")).toBeNull();
  });

  it("refuses a declared over-budget image", async () => {
    mockFetch(() => imageResponse(PNG, "image/png", { "content-length": String(MAX_VISUAL_ASSET_BYTES + 1) }));
    expect(await fetchVisualAsset(PUBLIC + "/big.png")).toBeNull();
  });

  it("rejects oversized image streams without a declared length", async () => {
    mockFetch(() => imageResponse(new Uint8Array(MAX_VISUAL_ASSET_BYTES + 1)));
    expect(await fetchVisualAsset(PUBLIC + "/stream.png")).toBeNull();
  });

  it("follows a safe redirect and refuses one into a private host", async () => {
    const fn = mockFetch((url) =>
      url === PUBLIC + "/start.png"
        ? new Response(null, { status: 302, headers: { location: PUBLIC + "/real.png" } })
        : imageResponse(),
    );
    expect(await fetchVisualAsset(PUBLIC + "/start.png")).toMatch(/^data:image\/png/);
    expect(fn).toHaveBeenCalledTimes(2);

    clearVisualAssetCache();
    const fn2 = mockFetch(() =>
      new Response(null, { status: 302, headers: { location: "http://127.0.0.1/evil.png" } }),
    );
    expect(await fetchVisualAsset(PUBLIC + "/evil.png")).toBeNull();
  });

  it("returns null on a network error", async () => {
    mockFetch(() => { throw new Error("net down"); });
    expect(await fetchVisualAsset(PUBLIC + "/x.png")).toBeNull();
  });

  it("caches the result (a second call does not re-fetch)", async () => {
    const fn = mockFetch(() => imageResponse());
    const a = await fetchVisualAsset(PUBLIC + "/cached.png");
    const b = await fetchVisualAsset(PUBLIC + "/cached.png");
    expect(a).toBe(b);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
