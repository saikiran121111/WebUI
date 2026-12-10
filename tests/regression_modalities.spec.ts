import { test, expect, type Page } from "@playwright/test";

/**
 * 2026-12-10 cleanup: the document-modality viewers (html srcDoc iframe,
 * resume preview, docx preview + chart embedding, xlsx tabs + ExcelJS
 * reopen, pptx carousel/slideshow, Power BI cross-filtering) and the
 * Decision Engine skill-injection layer left with the artifact tier, so
 * EVERY retired fence kind — fed through the real chat UI with a mocked
 * SSE upstream — now renders as escaped, copyable source in the code
 * block: zero preview iframes, zero /api/documents/* requests, zero
 * renderer mounts. Uploaded-file reading (pdf/docx/pptx/xlsx text) is
 * covered by tests/file-reading.spec.ts; the HTML source law by
 * tests/html-isolation.spec.ts.
 */

const ASSISTANT_DONE = '[data-testid="assistant-message"][data-state="complete"]';

/** Respond to every POST /api/chat with `content` streamed in small SSE
 *  frames. The x-decision-mode header carries the RETIRED mode name of the
 *  fence (html_render, excel, ppt, docs, chart…): the collapsed decision
 *  layer normalizes it at the read boundary, and the fence router renders
 *  the body as source (zero-collision rule). */
async function mockStream(page: Page, content: string, decisionMode: string, chunkSize = 64): Promise<void> {
  await page.route("**/api/chat", async (route) => {
    const frames: string[] = [];
    for (let i = 0; i < content.length; i += chunkSize) {
      const chunk = content.slice(i, i + chunkSize);
      frames.push(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
    }
    frames.push("data: [DONE]\n\n");
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream", "x-decision-mode": decisionMode },
      body: frames.join(""),
    });
  });
}

async function send(page: Page, text: string, timeout = 20_000): Promise<void> {
  const box = page.locator("textarea").first();
  await box.click();
  await box.fill(text);
  await box.press("Enter");
  await page.locator(ASSISTANT_DONE).first().waitFor({ timeout });
}

/** [fence kind, retired x-decision-mode, a body marker that must appear as
 *  visible source text]. */
const FENCES: Array<[string, string, string]> = [
  ["pdf", "pdf", "Quarterly revenue narrative"],
  ["docx", "docs", "Q4 Business Review"],
  ["pptx", "ppt", "Launch 2026"],
  ["xlsx", "excel", "revenue"],
  ["resume", "docs", "Ada Lovelace"],
  ["powerbi", "chart", "Total Revenue"],
  ["chart", "chart", "series"],
  ["mermaid", "diagram", "graph TD"],
  ["widget", "widget", "data-points"],
];

for (const [kind, mode, marker] of FENCES) {
  test(`${kind} fence: retired renderer mode normalizes to copyable source, zero iframes, zero document routes`, async ({ page }) => {
    let documentCalls = 0;
    await page.route("**/api/documents/**", async (route) => {
      documentCalls++;
      await route.continue();
    });
    await mockStream(page, `\`\`\`${kind}\n${marker}: inline body line\n\`\`\``, mode);
    await page.goto("http://localhost:3000/");
    await send(page, `show me the ${kind} block`);

    const block = page.locator('[data-testid="code-block"]').first();
    await expect(block).toBeVisible({ timeout: 15_000 });
    await expect(block.locator('[data-testid="code-body"]')).toContainText(marker);
    await expect(block.locator('[data-testid="code-copy-btn"]')).toBeVisible();
    // No renderer mounted: zero preview iframes and no /api/documents/* call.
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(documentCalls, `the retired ${kind} viewer called a document route`).toBe(0);
  });
}
