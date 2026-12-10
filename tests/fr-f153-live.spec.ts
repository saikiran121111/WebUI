/**
 * F153 §1 NAVIGATION-OWNERSHIP law, live — the deterministic journey the
 * unit suite pins but a live batch must walk. Run ONLY through
 * scripts/run-browser-e2e-exclusive.ps1 (exclusive lock, isolated store).
 *
 * 2026-12-10 cleanup: the artifact tier (```xlsx viewer, fenceRepair rounds,
 * doc-card partial export, ExcelJS reopen) and the media/Python capability
 * backend (handoff-ON Parakeet rows fr-F153e/f1–f4/g/h/i/j) left with it, so
 * this file keeps the one product law the removal must not break:
 *
 *  fr-F153d — NAVIGATION-OWNERSHIP law (§1, lib/chat/navOwner.ts): the
 *  audit race was "open slow A, then fast B — B paints, then A's late
 *  resolve overwrites it". A is a real conversation built with a ~26 KB
 *  answer, B a tiny one; A is clicked, then B IMMEDIATELY (A's load
 *  starts first and, being bigger, resolves LAST — exactly the audit
 *  shape). The screen must end on B and the sidebar must agree; a New
 *  clicked during A's load must keep the fresh screen. The unit suite
 *  __tests__/nav-ownership.test.ts pins the owner; this row walks the
 *  journey through the real sidebar and the real async IndexedDB loads.
 *
 * Results: docs/overnight/file-regression-fr-20261122a/results-live-f153.jsonl
 * (its own ledger — never the frozen matrix ledger).
 */
import { test, expect, Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const RESULTS = path.join(
  process.cwd(), "docs", "overnight", "file-regression-fr-20261122a", "results-live-f153.jsonl",
);
const STORE = path.join(process.cwd(), ".data", "e2e-store");
const IDENTITY = path.join(STORE, "launcher-identity.json");

const ASSISTANT_DONE = '[data-testid="assistant-message"][data-state="complete"]';
const ANSWER_BODY = '[data-testid="answer-body"]';
const NEW_CHAT = '[data-testid="sidebar-new-chat"]';

function record(row: string, obj: Record<string, unknown>): void {
  fs.appendFileSync(RESULTS, JSON.stringify({ ts: new Date().toISOString(), row, ...obj }) + "\n");
}

/** The launcher's identity record is this batch's wire proof (F152 Part 1
 *  law): isolated store, non-reused app. Read once; every row records the
 *  runId so the ledger binds to one exclusive window. */
let ID: any = null;
function identity(): any {
  if (ID) return ID;
  const j = JSON.parse(fs.readFileSync(IDENTITY, "utf8"));
  expect(j.schema, `identity schema: ${j.schema}`).toBe("ruke.e2e-launcher-identity.v1");
  expect(j.reusedForeign, "identity: a FOREIGN app owns the ports — this batch proves nothing").toBe(false);
  expect(String(j.storePath).replace(/\\/g, "/")).toContain(".data/e2e-store");
  ID = j;
  return j;
}

/** Respond to every POST /api/chat with `content` streamed in SSE frames.
 *  x-decision-mode is mandatory (the renderer mounts only on a matching
 *  active_mode — zero-collision rule); null normalizes to standard_chat. */
async function streamReply(page: Page, content: string, decisionMode: string | null = null): Promise<void> {
  const frames: string[] = [];
  const chunkSize = 64;
  for (let i = 0; i < content.length; i += chunkSize) {
    const chunk = content.slice(i, i + chunkSize);
    frames.push(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
  }
  frames.push("data: [DONE]\n\n");
  await page.route("**/api/chat", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream", "x-decision-mode": decisionMode ?? "standard_chat" },
      body: frames.join(""),
    });
  });
}

async function send(page: Page, text: string, timeout = 180_000): Promise<void> {
  const box = page.locator("textarea").first();
  await box.click();
  await box.fill(text);
  await box.press("Enter");
  await page.locator(ASSISTANT_DONE).first().waitFor({ timeout });
}

async function ensureReasoningOff(page: Page): Promise<void> {
  const effort = page.getByRole("button", { name: /^Reasoning effort:/ });
  if ((await effort.getAttribute("aria-label")) !== "Reasoning effort: Off") {
    await effort.click();
    await page.getByRole("menuitemradio", { name: "Off", exact: true }).click();
    await expect(effort).toHaveAttribute("aria-label", "Reasoning effort: Off");
  }
}

/** Newest store conversation whose JSON contains `needle`; returns its id
 *  (the file stem — data-conversation-id carries exactly this). */
function storeFind(needle: string): string {
  const recs = fs
    .readdirSync(STORE)
    .filter((f) => /^c_.*\.json$/.test(f))
    .map((f) => ({ f, m: fs.statSync(path.join(STORE, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m);
  for (const { f } of recs) {
    try {
      if (fs.readFileSync(path.join(STORE, f), "utf8").includes(needle)) return f.replace(/\.json$/, "");
    } catch { /* ignore unparseable */ }
  }
  throw new Error(`no store conversation contains ${needle}`);
}

// One serial chain: the reopen order needs the conversation fr-F153d builds
// first, and every row rides the single shared inference admission.
test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  identity();
  record("batch.identity", { runId: ID.runId, appStartedUtc: ID.appStartedUtc, llmResolved: ID.llmResolved });
});

// ── §1 NAVIGATION-OWNERSHIP law, live ──────────────────────────────────────

test("fr-F153d navigation: the latest click owns the screen; a late big-chat load never overwrites it; New owns over a load in flight", async ({ page }) => {
  test.setTimeout(420_000);
  const id = identity();
  // Build the audit's shape with REAL conversations: A is big (~26 KB
  // answer → its IndexedDB load resolves LAST), B is tiny.
  const BIG = "ALPHAMARKER section. ".repeat(1100);
  await streamReply(page, BIG);
  await page.goto("/");
  await ensureReasoningOff(page);
  await send(page, "F153 NAV ALPHA ledger build", 240_000);
  const idA = storeFind("ALPHAMARKER");

  await streamReply(page, "BRAVOMARKER noted.");
  await page.locator(NEW_CHAT).click();
  await send(page, "F153 NAV BRAVO note", 120_000);
  const idB = storeFind("BRAVOMARKER");
  await page.unroute("**/api/chat");
  record("fr-F153d.setup", { runId: id.runId, idA, idB });

  const row = (cid: string) => page.locator(`[data-testid="conversation-item"][data-conversation-id="${cid}"]`);

  // Phase 1: click slow A, then fast B IMMEDIATELY. With the audit bug the
  // late A resolve owns the screen (and the sidebar's activeId); the law
  // says the latest navigation (B) owns both.
  await page.goto("/");
  await expect(row(idA)).toBeVisible();
  await row(idA).click();
  await row(idB).click();
  await page.waitForTimeout(3000); // far past both IndexedDB loads
  const bodies = page.locator(ANSWER_BODY);
  const shown = await bodies.first().innerText().catch(() => "");
  record("fr-F153d.phase1", { shown: shown.slice(0, 80) });
  expect(shown, "the screen did not end on the latest navigation (B)").toContain("BRAVOMARKER");
  expect(await page.locator(ANSWER_BODY, { hasText: "ALPHAMARKER" }).count(),
    "the late A load overwrote B (navigation-ownership law)").toBe(0);
  // 2026-12-10: the V7 restructure styles the active row as
  // `chat-item active` (components/ui/Sidebar.tsx + styles/sidebar.css);
  // the legacy Tailwind `bg-white/[0.07]` class is gone.
  const clsB = await row(idB).first().getAttribute("class");
  const clsA = await row(idA).first().getAttribute("class");
  expect(clsB, "the sidebar does not agree with the screen (B active)").toContain("active");
  expect(clsA, "the late A load hijacked the sidebar activeId").not.toContain("active");

  // Phase 2: New during A's load — clear() owns the screen; A's late
  // resolve must not reload the chat the user left.
  await page.goto("/");
  await row(idA).click();
  await page.locator(NEW_CHAT).click();
  await page.waitForTimeout(3000);
  record("fr-F153d.phase2", { bodies: await bodies.count() });
  expect(await bodies.count(), "A's late load reloaded over the fresh New chat").toBe(0);
});
