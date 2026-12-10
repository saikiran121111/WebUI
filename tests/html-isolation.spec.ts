import { test, expect, type Page } from "@playwright/test";

/**
 * 2026-12-10 cleanup: the HTML artifact viewer (srcDoc iframe, sandbox
 * isolation, storage shim and the Fullscreen button) left with the artifact
 * tier, so EVERY ```html fence — new ones and old saved conversations —
 * renders as escaped source in the code block with ZERO preview iframes.
 * Deterministic: the fence arrives through a mocked SSE stream (zero model
 * traffic, zero inference load), so the run is fully reproducible.
 */

const ASSISTANT_DONE = '[data-testid="assistant-message"][data-state="complete"]';

async function mockStream(page: Page, content: string): Promise<void> {
  await page.route("**/api/chat", async (route) => {
    const frames: string[] = [];
    const chunk = 96;
    for (let i = 0; i < content.length; i += chunk) {
      frames.push(`data: ${JSON.stringify({ choices: [{ delta: { content: content.slice(i, i + chunk) } }] })}\n\n`);
    }
    frames.push("data: [DONE]\n\n");
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream", "x-decision-mode": "standard_chat" },
      body: frames.join(""),
    });
  });
}

async function send(page: Page, text: string): Promise<void> {
  const box = page.locator("textarea").first();
  await box.click();
  await box.fill(text);
  await box.press("Enter");
  await page.locator(ASSISTANT_DONE).first().waitFor({ timeout: 20_000 });
}

test("html fence renders as copyable source with zero preview iframes", async ({ page }) => {
  const artifact = [
    '<div id="r">probing</div>',
    "<script>",
    "var n=0;document.getElementById('r').textContent='v'+(++n);",
    "<\/script>",
  ].join("\n");
  await mockStream(page, "```html\n" + artifact + "\n```");
  await page.goto("/");
  await send(page, "html fence as source");

  const block = page.locator('[data-testid="code-block"]').first();
  await expect(block).toBeVisible({ timeout: 15_000 });
  // The model's markup is visible as escaped SOURCE text, not mounted HTML.
  const body = block.locator('[data-testid="code-body"]');
  await expect(body).toContainText("<div id=\"r\">probing</div>");
  await expect(body).toContainText("<script>");
  // Zero preview iframes: the srcDoc viewer, sandbox shim and Fullscreen
  // button are gone, so nothing embeds a frame for any fence.
  await expect(page.locator("iframe")).toHaveCount(0);
  // Copyable: the code block carries its own copy button.
  await expect(block.locator('[data-testid="code-copy-btn"]')).toBeVisible();
});

test("retired html modes normalize: an old html_render-labelled turn still shows source", async ({ page }) => {
  await page.route("**/api/chat", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream", "x-decision-mode": "html_render" },
      body:
        `data: ${JSON.stringify({ choices: [{ delta: { content: "```html\n<h1>old turn</h1>\n```" } }] })}\n\n` +
        "data: [DONE]\n\n",
    });
  });
  await page.goto("/");
  await send(page, "old html turn");
  const body = page.locator('[data-testid="code-body"]').first();
  await expect(body).toContainText("<h1>old turn</h1>");
  await expect(page.locator("iframe")).toHaveCount(0);
});
