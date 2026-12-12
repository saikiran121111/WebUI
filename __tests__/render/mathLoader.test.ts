import { describe, it, expect, vi, beforeEach } from "vitest";

// F157 honesty law: a math chunk that cannot load must resolve `null` after
// exactly one retry (never throw, never loop forever), so the renderer can
// surface the degradation instead of silently showing raw `$…$` TeX.
const state = vi.hoisted(() => ({ fail: true, calls: 0 }));

vi.mock("../../lib/render/math", () => {
  state.calls += 1;
  if (state.fail) return Promise.reject(new Error("chunk load failed"));
  return { mathPlugins: () => ({ remarkPlugins: ["remark-math"], rehypePlugins: ["rehype-katex"] }) };
});

import { loadMathBundle } from "../../lib/render/mathLoader";

describe("lazy math bundle loader", () => {
  beforeEach(() => {
    state.fail = true;
    state.calls = 0;
  });

  it("retries once then resolves null when the chunk cannot load", async () => {
    await expect(loadMathBundle()).resolves.toBeNull();
    // ESM does not cache failed requests — exactly two attempts, then honest null.
    expect(state.calls).toBe(2);
  });

  it("returns the module on the first successful load", async () => {
    state.fail = false;
    const mod = (await loadMathBundle()) as { mathPlugins(): unknown };
    expect(mod).toBeTruthy();
    expect(typeof mod.mathPlugins).toBe("function");
    expect(state.calls).toBe(1);
  });
});
