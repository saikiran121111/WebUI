import { test, expect, type FrameLocator, type Page } from "@playwright/test";
import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

/**
 * LIVE visual-quality comparison harness (brief 2026-12-10 §6).
 *
 * Runs the quality dataset (tests/fixtures/generative-ui-quality-prompts.json)
 * against the configured local model through the real app (NO mocked
 * /api/chat), via scripts/run-browser-e2e-exclusive.ps1. Run the SAME spec
 * before and after a skill/design-system change with QUALITY_RUN_TAG set to
 * a distinct tag (e.g. "baseline" / "after") so reports and screenshots never
 * overwrite each other. Rows APPEND (never wiped per invocation) so a run can
 * be batched across invocations; clear the report manually between full runs.
 *
 * Records per prompt: visual counts, fallback, page errors, latency, real
 * token usage from the SSE stream (when the server reports it), image-asset
 * resolution counts inside the visual, dataset-driven interaction results,
 * and screenshots (full page + visual element + post-interaction). Assertions
 * stay OBJECTIVE (turn completes, no uncaught page errors, a rendered visual
 * is not a fallback). Presentation judgment and visual quality are recorded
 * observations for review — never hardcoded pass/fail, never model-specific.
 */

const dataset = JSON.parse(
  readFileSync(path.join(__dirname, "fixtures", "generative-ui-quality-prompts.json"), "utf8"),
) as {
  prompts: Array<{
    id: string;
    category: string;
    prompt: string;
    visualExpected: boolean;
    steps: Array<{ kind: string; candidates?: string[] }>;
  }>;
};

const TAG = process.env.QUALITY_RUN_TAG || "run";
const ASSISTANT_DONE = '[data-testid="assistant-message"][data-state="complete"]';
const VISUAL = '[data-testid="generated-visual"]';
// Evidence-preservation law (baseline run 2026-12-11): Playwright EMPTIES its
// outputDir (`test-results/`) at the START of every run, which silently deleted
// an earlier batch's appended JSONL rows + screenshots. Batched APPEND runs
// must write OUTSIDE the outputDir; .data/ is gitignored scratch.
const REPORT_DIR = path.join(process.cwd(), ".data", "quality-runs");
const REPORT = path.join(REPORT_DIR, `generative-ui-quality-${TAG}.jsonl`);

/** The configured model reasons at "medium" effort; complex-visual turns
 *  (measured: 4.5 min reasoning alone on a photo+illustration prompt; a
 *  baseline run OBSERVED a >10 min completion on hdd-ssd-photos — itself a
 *  latency finding) can run 10-15 min. waitFor resolves at completion, so the
 *  generous ceiling costs nothing on fast prompts. */
const WAIT_MS = 900_000;

interface StepResult {
  kind: string;
  detail: string;
  ok: boolean;
  error?: string;
}

interface Row {
  id: string;
  category: string;
  prompt: string;
  visualExpected: boolean;
  visualCount: number;
  fallbackCount: number;
  iframeCount: number;
  visualRendered: boolean;
  imgAssetCount: number;
  imgFailedCount: number;
  imgTotalCount: number;
  steps: StepResult[];
  usage: { promptTokens?: number; completionTokens?: number } | null;
  sseChars: number;
  answerChars: number;
  pageErrors: string[];
  ms: number;
}

function appendRow(row: Row): void {
  mkdirSync(REPORT_DIR, { recursive: true });
  appendFileSync(REPORT, JSON.stringify(row) + "\n", "utf8");
}

async function sendAndWait(page: Page, text: string): Promise<void> {
  const box = page.locator("textarea").first();
  await box.click();
  await box.fill(text);
  await box.press("Enter");
  await page.locator(ASSISTANT_DONE).first().waitFor({ timeout: WAIT_MS });
}

/** Best-effort interaction steps inside the first visual's sandbox frame. */
async function runSteps(frame: FrameLocator, steps: Array<{ kind: string; candidates?: string[] }>): Promise<StepResult[]> {
  const results: StepResult[] = [];
  for (const step of steps) {
    const detail = step.kind === "clickText" ? `clickText ${JSON.stringify(step.candidates)}` : step.kind;
    try {
      if (step.kind === "clickText") {
        let clicked = false;
        for (const text of step.candidates ?? []) {
          const byRole = frame.getByRole("button", { name: text, exact: false });
          if ((await byRole.count()) > 0) {
            await byRole.first().click({ timeout: 5000 });
            clicked = true;
            break;
          }
          const byText = frame.getByText(text, { exact: false });
          if ((await byText.count()) > 0) {
            await byText.first().click({ timeout: 5000 });
            clicked = true;
            break;
          }
        }
        results.push({ kind: step.kind, detail, ok: clicked, error: clicked ? undefined : "no matching control" });
      } else if (step.kind === "nudgeRange") {
        const el = frame.locator('input[type="range"]').first();
        if ((await el.count()) === 0) {
          results.push({ kind: step.kind, detail, ok: false, error: "no range input" });
          continue;
        }
        await el.evaluate((node: HTMLInputElement) => {
          const min = Number(node.min || 0);
          const max = Number(node.max || 100);
          const cur = Number.isFinite(Number(node.value)) ? Number(node.value) : min;
          const next = Math.min(max, cur + Math.max(1, Math.round((max - min) * 0.25)));
          node.value = String(next);
          node.dispatchEvent(new Event("input", { bubbles: true }));
          node.dispatchEvent(new Event("change", { bubbles: true }));
        });
        results.push({ kind: step.kind, detail, ok: true });
      } else if (step.kind === "firstButton") {
        const btn = frame.locator("button, .viz-btn, [role='button']").first();
        if ((await btn.count()) === 0) {
          results.push({ kind: step.kind, detail, ok: false, error: "no button-like control" });
          continue;
        }
        await btn.click({ timeout: 5000 });
        results.push({ kind: step.kind, detail, ok: true });
      } else {
        results.push({ kind: step.kind, detail, ok: false, error: "unknown step kind" });
      }
    } catch (err) {
      results.push({ kind: step.kind, detail, ok: false, error: String(err).slice(0, 200) });
    }
  }
  return results;
}

test.describe.configure({ mode: "serial" });

for (const p of dataset.prompts) {
  test(`quality ${p.id}: ${p.category}`, async ({ page }) => {
    test.setTimeout(WAIT_MS + 60_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));

    // Real token usage rides the SSE stream when the server reports it
    // (stream_options.include_usage). Capture the FIRST /api/chat response.
    let usageBody: Promise<string> | null = null;
    page.on("response", (res) => {
      if (usageBody) return;
      if (res.url().includes("/api/chat") && res.request().method() === "POST") {
        usageBody = res.text().catch(() => "");
      }
    });

    const t0 = Date.now();
    await page.goto("/");
    // F157 validity law: the persistent e2e profile restores the PREVIOUS run's
    // latest conversation on "/", so a send without "New chat" measures a stale
    // conversation's first visual. Every row starts on a guaranteed-fresh chat.
    // f157c race law: the restore can land AFTER the click; the count(0) guard
    // (same convention as search-gate/mhr specs) fails loudly instead of
    // silently measuring the restored thread's first assistant message.
    await page.getByTestId("sidebar-new-chat").click();
    await expect(page.locator('[data-testid="assistant-message"]')).toHaveCount(0);
    await sendAndWait(page, p.prompt);
    await page.waitForTimeout(2000); // let the sandbox boot + report ready/size

    const visualCount = await page.locator(VISUAL).count();
    const fallbackCount = await page.locator('[data-testid="generated-visual-fallback"]').count();
    const iframeCount = await page.locator("iframe").count();
    const answerText = (await page.locator('[data-testid="answer-body"]').first().innerText().catch(() => "")) ?? "";

    // Image-asset resolution inside the visual (the discovery→resolver path).
    let imgAssetCount = 0;
    let imgFailedCount = 0;
    let imgTotalCount = 0;
    let steps: StepResult[] = [];
    if (visualCount > 0) {
      // Frame acquisition law (baseline passes 2026-12-11): elementHandle() →
      // contentFrame() returns null for the `loading="lazy"` sandbox iframe
      // until it is in the viewport — even after scrollIntoViewIfNeeded + a
      // 10 s poll it stayed null, silently recording steps:[] on a v:1 row.
      // frameLocator() resolves through Playwright's own actionability waits
      // at each call, so it attaches the lazy frame reliably.
      const frame = page.frameLocator(`${VISUAL} iframe`).first();
      await page.locator(VISUAL).first().scrollIntoViewIfNeeded();
      await frame.locator("body").waitFor({ timeout: 15_000 }).catch(() => undefined);
      imgAssetCount = await frame.locator("img[data-asset]").count();
      imgFailedCount = await frame.locator("img[data-asset-failed='true']").count();
      imgTotalCount = await frame.locator("img").count();
      steps = await runSteps(frame, p.steps);
      await page.waitForTimeout(1500); // let interactions settle
      imgFailedCount = await frame.locator("img[data-asset-failed='true']").count();
    }

    // Screenshots are evidence, never a failure condition.
    try {
      mkdirSync(REPORT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(REPORT_DIR, `quality-${TAG}-${p.id}.png`), fullPage: true });
      if (visualCount > 0) {
        await page.locator(VISUAL).first().screenshot({ path: path.join(REPORT_DIR, `quality-${TAG}-${p.id}-visual.png`) });
        if (steps.length > 0 && steps.some((s) => s.ok)) {
          await page.locator(VISUAL).first().screenshot({ path: path.join(REPORT_DIR, `quality-${TAG}-${p.id}-interact.png`) });
        }
      }
    } catch { /* evidence only */ }

    // Usage: real tokens when the stream reported them; otherwise the raw SSE
    // size is the honest proxy (recorded, never invented).
    let usage: Row["usage"] = null;
    let sseChars = 0;
    if (usageBody) {
      const body = await Promise.race([usageBody, new Promise<string>((r) => setTimeout(() => r(""), 3000))]);
      sseChars = body.length;
      const c = body.match(/"completion_tokens"\s*:\s*(\d+)/) ?? body.match(/"completionTokens"\s*:\s*(\d+)/);
      const pr = body.match(/"prompt_tokens"\s*:\s*(\d+)/) ?? body.match(/"promptTokens"\s*:\s*(\d+)/);
      if (c || pr) usage = { ...(pr ? { promptTokens: Number(pr[1]) } : {}), ...(c ? { completionTokens: Number(c[1]) } : {}) };
    }

    const row: Row = {
      id: p.id,
      category: p.category,
      prompt: p.prompt,
      visualExpected: p.visualExpected,
      visualCount,
      fallbackCount,
      iframeCount,
      visualRendered: visualCount > 0 && fallbackCount === 0,
      imgAssetCount,
      imgFailedCount,
      imgTotalCount,
      steps,
      usage,
      sseChars,
      answerChars: answerText.length,
      pageErrors,
      ms: Date.now() - t0,
    };
    appendRow(row); // kill-safe: the row survives even if a later test is cut off

    // OBJECTIVE invariants only — judgment/quality are observed, not asserted.
    expect(pageErrors, `uncaught page errors for ${p.id}`).toHaveLength(0);
    if (visualCount > 0) {
      expect(fallbackCount, `visual ${p.id} rendered as a fallback`).toBe(0);
    }
  });
}