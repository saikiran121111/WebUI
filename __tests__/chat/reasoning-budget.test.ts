import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatClient } from "../../lib/chat/client";

/**
 * Reasoning budget forwarding (fix 2026-12-10): the user-selected effort must
 * reach the provider as the standard `reasoning_effort` word WITH a numeric
 * `reasoning_budget_tokens` cap (Disabled 0; Low 1,024; Medium 4,096; High
 * 16,384; Extended/max = explicitly chosen, unlimited). The old client dropped
 * "off" entirely, so the provider default kept thinking ON (~50k tokens).
 */
function sentBody(reasoning_effort?: string): Record<string, unknown> {
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) =>
    new Response("data: [DONE]\n\n", {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const client = new ChatClient("http://test/api/chat", "no-key", "model-x");
  void client.chat({ messages: [{ role: "user", content: "hi" }], reasoning_effort }, () => {});
  return JSON.parse(String(fetchMock.mock.calls[0][1].body));
}

afterEach(() => vi.unstubAllGlobals());

describe("buildBody reasoning budget mapping", () => {
  it("forwards 'off' explicitly with a zero reasoning budget", () => {
    const body = sentBody("off");
    expect(body.reasoning_effort).toBe("off");
    expect(body.reasoning_budget_tokens).toBe(0);
  });

  it("maps low/medium/high to provider budgets", () => {
    expect(sentBody("low").reasoning_budget_tokens).toBe(1024);
    expect(sentBody("medium").reasoning_budget_tokens).toBe(4096);
    expect(sentBody("high").reasoning_budget_tokens).toBe(16384);
    expect(sentBody("low").reasoning_effort).toBe("low");
    expect(sentBody("medium").reasoning_effort).toBe("medium");
    expect(sentBody("high").reasoning_effort).toBe("high");
  });

  it("'max' is the explicitly chosen Extended level: forwarded, unlimited", () => {
    const body = sentBody("max");
    expect(body.reasoning_effort).toBe("max");
    expect(body.reasoning_budget_tokens).toBeUndefined();
  });

  it("keeps the reasoning budget separate from the output max_tokens", () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) =>
      new Response("data: [DONE]\n\n", {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    void new ChatClient("http://test/api/chat", "no-key", "m").chat({
      messages: [{ role: "user", content: "hi" }],
      reasoning_effort: "medium",
      max_tokens: 900,
    }, () => {});
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.reasoning_budget_tokens).toBe(4096);
    expect(body.max_tokens).toBe(900);
  });

  it("sends no reasoning fields when the request has none", () => {
    const body = sentBody(undefined);
    expect(body.reasoning_effort).toBeUndefined();
    expect(body.reasoning_budget_tokens).toBeUndefined();
  });
});
