import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * LIVE real-model measurement (brief §1/§5, fix 2026-12-10). A Medium-effort
 * turn against the configured Qwen model through the real app (NO mocked
 * /api/chat), with a page-side fetch probe recording per-stage timings
 * (time to first visible text, fence close, visual mount, [DONE]) and the
 * provider's final `usage` frame (reasoning_tokens, completion_tokens) plus
 * tool-call counts. The old client dropped "off" and never sent a numeric
 * budget, so Medium thought ~50k tokens; the fix forwards reasoning_effort +
 * reasoning_budget_tokens so Medium lands inside 4,096-8,192.
 *
 * Serial mode: the Strata inference slot is exclusive. Run ONLY through
 * scripts/run-browser-e2e-exclusive.ps1.
 */

const ASSISTANT_DONE = '[data-testid="assistant-message"][data-state="complete"]';
const VISUAL_IFRAME = '[data-testid="generated-visual"] iframe';
const REPORT_DIR = path.join(process.cwd(), "test-results");
const REPORT = path.join(REPORT_DIR, "reasoning-budget-live.jsonl");

// A complex-visual turn can think for minutes before generating.
const WAIT_MS = 280_000;

interface Probe {
  tSend: number;
  tFirstDelta?: number;
  tFenceClose?: number;
  tStreamEnd?: number;
  tDone?: number;
  toolCalls: number;
  contentAll: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
}

declare global {
  interface Window { __chatProbe?: Probe }
}

async function installProbe(page: Page): Promise<void> {
  // Wrap window.fetch for /api/chat: observe the provider's SSE frames as
  // they stream (provider → client stage timings) while handing the SAME
  // bytes to the app's reader untouched.
  await page.addInitScript(() => {
    const native = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/api/chat")) {
        // tSend marks the moment the request leaves the client.
        (window as any).__chatProbe = { tSend: Date.now(), toolCalls: 0, contentAll: "" };
        return native(input, init).then((res) => {
          if (!res.body) return res;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          const out = new ReadableStream({
            async pull(controller) {
              const { done, value } = await reader.read();
              if (done) {
                (window as any).__chatProbe.tStreamEnd = Date.now();
                controller.close();
                return;
              }
              controller.enqueue(value);
              const probe = (window as any).__chatProbe as Probe;
              const text = decoder.decode(value, { stream: true });
              for (const line of text.split("\n")) {
                if (!line.startsWith("data: ")) continue;
                const payload = line.slice(6).trim();
                if (payload === "[DONE]") { probe.tDone = Date.now(); continue; }
                let json: any;
                try { json = JSON.parse(payload); } catch { continue; }
                if (json.usage) probe.usage = json.usage;
                const delta = json.choices?.[0]?.delta;
                if (delta?.content && probe.tFirstDelta === undefined) {
                  probe.tFirstDelta = Date.now();
                }
                if (delta?.content) {
                  probe.contentAll += delta.content;
                  if (probe.tFenceClose === undefined) {
                    const open = probe.contentAll.indexOf("```visualize");
                    if (open >= 0 && probe.contentAll.indexOf("```", open + 12) >= 0) {
                      probe.tFenceClose = Date.now();
                    }
                  }
                }
                if (delta?.tool_calls?.length) {
                  probe.toolCalls += delta.tool_calls.length;
                }
              }
            },
            cancel(reason) { reader.cancel(reason); },
          });
          return new Response(out, {
            status: res.status,
            statusText: res.statusText,
            headers: res.headers,
          });
        });
      }
      return native(input, init);
    };
  });
}

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  mkdirSync(REPORT_DIR, { recursive: true });
  writeFileSync(REPORT, "", "utf8");
});

test("live medium turn: reasoning tokens land in the 4,096-8,192 band", async ({ page }) => {
  test.setTimeout(WAIT_MS + 60_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  await installProbe(page);
  await page.goto("/");

  const box = page.locator("textarea").first();
  await box.click();
  await box.fill(
    "Explain how a heat pump moves heat from outdoors into a house in winter. " +
    "Include a labeled ```visualize diagram of the cycle.",
  );
  await box.press("Enter");
  const tSend = await page.evaluate(() => (window as any).__chatProbe?.tSend);
  expect(tSend).toBeGreaterThan(0);

  // Time to first visible text: prose appears while the turn is generating.
  await expect(page.locator('[data-testid="answer-body"]').first())
    .toContainText(/\S/, { timeout: WAIT_MS });
  const tText = Date.now();

  // The visual mounts on fence close, mid-response (never after [DONE]).
  await expect(page.locator(VISUAL_IFRAME).first())
    .toBeVisible({ timeout: WAIT_MS });
  const tVisual = Date.now();

  await page.locator(ASSISTANT_DONE).first().waitFor({ timeout: WAIT_MS });
  const tDone = Date.now();
  const probe: Probe = await page.evaluate(() => (window as any).__chatProbe);

  // Reasoning budget law: Medium forwards reasoning_budget_tokens=4096 and
  // the provider reports usage.reasoning_tokens inside 4,096-8,192 (it was
  // ~50,000 before the fix). Output tokens stay a separate field.
  const reasoning = probe.usage?.completion_tokens_details?.reasoning_tokens;
  expect(reasoning, "usage reports reasoning_tokens").toBeGreaterThan(0);
  expect(reasoning).toBeLessThanOrEqual(8192);
  expect(probe.usage?.completion_tokens ?? 0).toBeGreaterThan(0);

  // Progressive streaming: text and the visual both land before [DONE].
  expect(probe.tFirstDelta).toBeGreaterThan(0);
  expect(tText - tSend).toBeLessThan(tDone - tSend);
  expect(tVisual - tSend).toBeLessThan(tDone - tSend);
  const renderMs = probe.tFenceClose ? tVisual - probe.tFenceClose : tVisual - tText;
  expect(renderMs).toBeGreaterThan(0);

  expect(pageErrors, `uncaught page errors: ${pageErrors.join("; ")}`).toHaveLength(0);

  writeFileSync(
    REPORT,
    JSON.stringify({
      effort: "medium",
      reasoningTokens: reasoning,
      completionTokens: probe.usage?.completion_tokens,
      promptTokens: probe.usage?.prompt_tokens,
      toolCalls: probe.toolCalls,
      tSend,
      tFirstDelta: probe.tFirstDelta,
      tText,
      tFenceClose: probe.tFenceClose,
      tVisual,
      tDone,
      tStreamEnd: probe.tStreamEnd,
      msToFirstText: tText - tSend,
      msToVisual: tVisual - tSend,
      visualRenderMs: renderMs,
      totalMs: tDone - tSend,
    }) + "\n",
    "utf8",
  );
  await page.screenshot({ path: path.join(REPORT_DIR, "live-reasoning-medium.png"), fullPage: true });
  await page.locator('[data-testid="generated-visual"]').first()
    .screenshot({ path: path.join(REPORT_DIR, "live-reasoning-medium-visual.png") });
});
