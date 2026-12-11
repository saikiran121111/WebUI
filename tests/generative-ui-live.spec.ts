import { test, expect, type Page } from "@playwright/test";
import { readFileSync, appendFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

/**
 * LIVE real-model validation of the universal generative response engine
 * (brief refinement §5–§6). Runs the prepared 20-prompt dataset against the
 * configured Qwen model through the real app (NO mocked /api/chat) via the
 * exclusive runner.
 *
 * This spec does NOT hardcode presentation behavior: it RECORDS observations
 * per prompt (did a visual appear, did it render vs fall back, page errors,
 * prose) into a kill-safe JSONL report, and asserts only OBJECTIVE invariants
 * (the turn completes, no uncaught page errors, a rendered visual is not a
 * fallback). Whether a visual was APPROPRIATE (presentation judgment) and its
 * visual quality are observations for review, never hardcoded pass/fail.
 *
 * Serial mode: the Strata inference slot is exclusive — one model turn at a
 * time. Run ONLY through scripts/run-browser-e2e-exclusive.ps1.
 */

const dataset = JSON.parse(
  readFileSync(path.join(__dirname, "fixtures", "generative-ui-validation-prompts.json"), "utf8"),
) as { prompts: Array<{ id: string; category: string; prompt: string; visualExpected: boolean; rationale: string }> };

const ASSISTANT_DONE = '[data-testid="assistant-message"][data-state="complete"]';
const REPORT_DIR = path.join(process.cwd(), "test-results");
const REPORT = path.join(REPORT_DIR, "generative-ui-live-report.jsonl");

interface Row {
  id: string;
  category: string;
  prompt: string;
  visualExpected: boolean;
  visualCount: number;
  fallbackCount: number;
  iframeCount: number;
  visualRendered: boolean;
  pageErrors: string[];
  answerChars: number;
  answerSnippet: string;
  ms: number;
}

function appendRow(row: Row): void {
  mkdirSync(REPORT_DIR, { recursive: true });
  appendFileSync(REPORT, JSON.stringify(row) + "\n", "utf8");
}

// The configured Qwen model reasons at "medium" effort; a complex-visual turn
// can think for ~2-4 min before/while generating, so the wait is generous.
const WAIT_MS = 280_000;

async function sendAndWait(page: Page, text: string): Promise<void> {
  const box = page.locator("textarea").first();
  await box.click();
  await box.fill(text);
  await box.press("Enter");
  await page.locator(ASSISTANT_DONE).first().waitFor({ timeout: WAIT_MS });
}

test.describe.configure({ mode: "serial" });

// Fresh report per run.
test.beforeAll(() => {
  mkdirSync(REPORT_DIR, { recursive: true });
  writeFileSync(REPORT, "", "utf8");
});

for (const p of dataset.prompts) {
  test(`live ${p.id}: ${p.category}`, async ({ page }) => {
    test.setTimeout(WAIT_MS + 40_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    const t0 = Date.now();
    await page.goto("/");
    await sendAndWait(page, p.prompt);

    // Give any sandbox a moment to boot + report ready/size.
    await page.waitForTimeout(2000);

    const visualCount = await page.locator('[data-testid="generated-visual"]').count();
    const fallbackCount = await page.locator('[data-testid="generated-visual-fallback"]').count();
    const iframeCount = await page.locator("iframe").count();
    const body = page.locator('[data-testid="answer-body"]').first();
    const answerText = (await body.innerText().catch(() => "")) ?? "";

    // Visual-quality evidence: a full-page shot + the rendered visual element.
    try {
      mkdirSync(REPORT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(REPORT_DIR, `live-${p.id}.png`), fullPage: true });
      if (visualCount > 0) {
        await page.locator('[data-testid="generated-visual"]').first()
          .screenshot({ path: path.join(REPORT_DIR, `live-${p.id}-visual.png`) });
      }
    } catch { /* screenshots are evidence, never a failure condition */ }

    const row: Row = {
      id: p.id,
      category: p.category,
      prompt: p.prompt,
      visualExpected: p.visualExpected,
      visualCount,
      fallbackCount,
      iframeCount,
      visualRendered: visualCount > 0 && fallbackCount === 0,
      pageErrors,
      answerChars: answerText.length,
      answerSnippet: answerText.slice(0, 240),
      ms: Date.now() - t0,
    };
    appendRow(row); // kill-safe: the row survives even if a later test is cut off

    // OBJECTIVE invariants only — judgment/quality are observed, not asserted.
    expect(pageErrors, `uncaught page errors for ${p.id}`).toHaveLength(0);
    if (visualCount > 0) {
      // A rendered visual must not have degraded to the fallback.
      expect(fallbackCount, `visual ${p.id} rendered as a fallback`).toBe(0);
    }
  });
}