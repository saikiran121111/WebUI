import { test, expect, type Page } from "@playwright/test";
import type { Conversation } from "../lib/types";

/**
 * Universal generative presentation (brief 2026-12-10). The reserved
 * ```visualize fence mounts the sandboxed renderer; ordinary code fences (```html
 * and every other language) stay escaped source with ZERO preview iframes
 * (criterion 22 — html-isolation.spec.ts pins that separately). Deterministic:
 * the fence arrives through a mocked SSE stream (zero model traffic, zero
 * inference load), so the run is fully reproducible.
 */

const ASSISTANT_DONE = '[data-testid="assistant-message"][data-state="complete"]';
const VISUAL_IFRAME = '[data-testid="generated-visual"] iframe';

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

/** The sandboxed visual's content frame (srcdoc), waited until loaded. */
async function visualFrame(page: Page) {
  const iframe = page.locator(VISUAL_IFRAME).first();
  await expect(iframe).toBeVisible({ timeout: 15_000 });
  const handle = await iframe.elementHandle();
  expect(handle).not.toBeNull();
  const frame = await handle!.contentFrame();
  expect(frame).not.toBeNull();
  await frame!.waitForLoadState("load");
  return frame!;
}

test.beforeEach(async ({ page }) => {
  // Keep mocked turns out of local history and start with an empty thread.
  await page.route("**/api/conversations**", route =>
    route.fulfill({ json: route.request().method() === "GET" ? [] : { ok: true } }));
});

test("math metrics and SVG paint survive density changes and an incomplete display", async ({ page }) => {
  await mockStream(page, [
    "Within prose $\\dfrac{1}{1+\\frac{x_i^2}{\\sqrt{y}}}$ continues here.",
    "", "$$", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}$$",
    "", "$$", "\\sqrt{x", "## Next", "", "Still readable.",
    "~~~visualize",
    '<svg viewBox="0 0 240 60"><marker id="tip"><path d="M0 0L3 1L0 2Z"/></marker>',
    '<text x="5" y="25">Start</text><line x1="60" y1="20" x2="150" y2="20" marker-end="url(#tip)"/>',
    '<circle cx="180" cy="20" r="12" fill="black" stroke="var(--viz-line)"/></svg>',
    "~~~",
  ].join("\n"));
  await page.goto("/");
  await send(page, "Check the layout");
  const body = page.getByTestId("answer-body");
  await expect(body.locator(".katex-display .mtable")).toHaveCount(1);
  await expect(body.locator("h2")).toHaveText("Next");
  await expect(body.locator(".katex .strut").first()).toHaveCSS("display", "inline-block");
  await expect(body.locator(".frac-line").first()).toHaveCSS("box-sizing", "content-box");
  const frame = await visualFrame(page);
  await expect(frame.locator("text")).toHaveCSS("fill", await frame.locator("body").evaluate(el => getComputedStyle(el).color));
  await expect(frame.locator("marker path")).not.toHaveCSS("fill", "rgb(0, 0, 0)");
  await expect(frame.locator("line")).not.toHaveCSS("stroke", "none");
  await expect(frame.locator("circle")).toHaveCSS("fill", "rgb(0, 0, 0)");

  await page.evaluate(() => document.fonts.ready);
  const heights = [];
  const metrics = [];
  for (const density of ["compact", "comfortable", "airy"]) {
    await page.evaluate(d => { document.documentElement.dataset.density = d; }, density);
    heights.push(await body.evaluate(el => el.getBoundingClientRect().height));
    // Layout heights are stable even when fractional viewport coordinates
    // round differently as the surrounding paragraph moves.
    metrics.push(await body.locator(".katex .base, iframe").evaluateAll(nodes =>
      nodes.map(el => getComputedStyle(el).height)));
  }
  expect(heights[0]).toBeLessThan(heights[1]);
  expect(heights[1]).toBeLessThan(heights[2]);
  expect(metrics[0]).toEqual(metrics[1]);
  expect(metrics[1]).toEqual(metrics[2]);
});

test("diagram repair preserves intentional contrast and fits overflowing vertical text", async ({ page }) => {
  await mockStream(page, [
    "~~~visualize",
    '<svg viewBox="0 0 420 210" style="width:100%">',
    '<rect id="strip" x="15" y="10" width="46" height="160" fill="#f8f9fa"/>',
    '<text id="name" transform="translate(38 155) rotate(-90)" text-anchor="middle">Return channel</text>',
    '<circle id="paper" cx="160" cy="80" r="60" fill="white"/>',
    '<text x="160" y="85" text-anchor="middle" fill="black">Print</text>',
    '<circle id="inset" cx="320" cy="80" r="60" fill="white"/>',
    '<text x="320" y="85" text-anchor="middle" fill="var(--missing)">Detail</text>',
    '<path d="M160 160H320" stroke="var(--undefined-line)"/>',
    '</svg>', "~~~",
  ].join("\n"));
  await page.goto("/");
  await send(page, "Check the diagram");
  const frame = await visualFrame(page);
  await expect(frame.locator("#strip")).not.toHaveCSS("fill", "rgb(248, 249, 250)");
  await expect(frame.locator("#paper")).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(frame.locator("#inset")).not.toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(frame.locator("path")).not.toHaveCSS("stroke", "none");
  const strip = await frame.locator("#strip").boundingBox();
  const label = await frame.locator("#name").boundingBox();
  expect(label!.y).toBeGreaterThan(strip!.y);
  expect(label!.y + label!.height).toBeLessThan(strip!.y + strip!.height);
});

test("ordinary and explicit image URLs share the host loader without iframe networking", async ({ page }) => {
  const url = "https://images.example.org/preview";
  const requests: string[] = [];
  let direct = 0;
  await page.route(url, route => { direct++; return route.abort(); });
  await page.route("**/api/visual-asset", route => {
    requests.push(route.request().postDataJSON().url);
    return route.fulfill({ json: { dataUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" } });
  });
  await mockStream(page, [
    "~~~visualize",
    `<div class="viz-gallery"><img src="${url}" alt="A"><img data-asset="image:${url}" alt="B"></div>`,
    "~~~",
  ].join("\n"));
  await page.goto("/");
  await send(page, "Render the images");
  const frame = await visualFrame(page);
  await expect.poll(() => frame.locator("img").evaluateAll(images =>
    images.map(image => (image as HTMLImageElement).naturalWidth))).toEqual([1, 1]);
  expect(requests).toEqual([url]);
  expect(direct).toBe(0);
});

test("visualize fence renders a sandboxed interactive visual", async ({ page }) => {
  const visual = [
    '<div id="probe" class="viz-node-label">interactive visual</div>',
    '<input id="slider" class="viz-input" type="range" min="0" max="10" value="4">',
    "<script>",
    "document.getElementById('probe').textContent = 'ran:' + (typeof window.ruke.saveState);",
    "<\/script>",
  ].join("\n");
  await mockStream(page, "Here is a visual:\n```visualize\n" + visual + "\n```\nHope that helps.");
  await page.goto("/");
  await send(page, "show me a visual");

  // The sandbox iframe exists with the opaque-origin sandbox flag ONLY.
  const iframe = page.locator(VISUAL_IFRAME).first();
  await expect(iframe).toHaveAttribute("sandbox", "allow-scripts");
  const sandbox = await iframe.getAttribute("sandbox");
  expect(sandbox).toBe("allow-scripts");
  expect(sandbox).not.toContain("allow-same-origin");

  // The model's markup rendered INSIDE the frame and its script ran (the bridge
  // was present before it executed).
  const frame = await visualFrame(page);
  await expect(frame.locator("#probe")).toHaveText("ran:function");
  await expect(frame.locator("#slider")).toBeVisible();
  // Surrounding prose stays native (one continuous response).
  await expect(page.locator('[data-testid="answer-body"]')).toContainText("Here is a visual:");
  await expect(page.locator('[data-testid="answer-body"]')).toContainText("Hope that helps.");
});

test("generated script is isolated: no parent DOM access, bridge present, no network", async ({ page }) => {
  const visual = [
    '<div id="iso-probe" style="width:8px;height:8px;background:var(--viz-muted)"></div>',
    "<script>",
    "window.__bridgeOk = typeof window.ruke.saveState === 'function' &&",
    "  typeof window.ruke.submit === 'function' && typeof window.ruke.sendMessage === 'function';",
    "try { window.parent.document; window.__parentAccess = 'allowed'; }",
    "catch (e) { window.__parentAccess = 'blocked'; }",
    "fetch('http://example.invalid/x').then(() => { window.__net = 'allowed'; },",
    "  () => { window.__net = 'blocked'; });",
    "<\/script>",
  ].join("\n");
  await mockStream(page, "```visualize\n" + visual + "\n```");
  await page.goto("/");
  await send(page, "isolation probe");

  const frame = await visualFrame(page);
  // The host bridge (saveState/submit/sendMessage) exists inside the sandbox.
  expect(await frame.evaluate(() => (window as any).__bridgeOk)).toBe(true);
  // Opaque origin: the parent document is unreachable.
  expect(await frame.evaluate(() => (window as any).__parentAccess)).toBe("blocked");
  // connect-src 'none': arbitrary network is refused.
  await frame.waitForFunction(() => (window as any).__net !== undefined, { timeout: 10_000 });
  expect(await frame.evaluate(() => (window as any).__net)).toBe("blocked");
});

test("ordinary code fences stay source while the visualize fence renders (interleaving)", async ({ page }) => {
  const content = [
    "First the code:",
    "```html",
    "<h1>not executed</h1>",
    "```",
    "Then a visual:",
    "```visualize",
    '<div id="only-visual">generated</div>',
    "```",
    "Then more prose.",
  ].join("\n");
  await mockStream(page, content);
  await page.goto("/");
  await send(page, "interleave code and visual");

  // Exactly ONE iframe — the visualize fence. The ```html fence is escaped
  // source in a code block (criterion 22: ordinary code never executes).
  await expect(page.locator("iframe")).toHaveCount(1);
  const htmlBlock = page.locator('[data-testid="code-block"]').first();
  await expect(htmlBlock.locator('[data-testid="code-body"]')).toContainText("<h1>not executed</h1>");
  // The visual rendered inside the single sandbox frame.
  const frame = await visualFrame(page);
  await expect(frame.locator("#only-visual")).toHaveText("generated");
  // Prose order preserved around the visual.
  const body = page.locator('[data-testid="answer-body"]');
  await expect(body).toContainText("First the code:");
  await expect(body).toContainText("Then a visual:");
  await expect(body).toContainText("Then more prose.");
});

test("a runaway loop inside the sandbox is recovered by the host watchdog", async ({ page }) => {
  // The sandbox's heartbeat stops when a synchronous loop blocks its thread;
  // the host's staleness watchdog then tears the iframe down and shows the
  // readable fallback — the surrounding response is preserved. iframe isolation
  // alone does NOT contain a hung loop; this is the recovery mechanism.
  const visual = '<div id="p">start</div><script>while (true) { }</script>';
  await mockStream(page, "Working on it:\n```visualize\n" + visual + "\n```");
  await page.goto("/");
  await send(page, "runaway loop");

  // Prose before the fence survives.
  await expect(page.locator('[data-testid="answer-body"]')).toContainText("Working on it:");
  // The watchdog recovers the hung visual (~9s stale beat) into the fallback.
  await expect(page.locator('[data-testid="generated-visual-fallback"]')).toBeVisible({ timeout: 25_000 });
  // F155: the fallback is a short readable note — the raw implementation
  // source (script text) NEVER leaks into the conversation.
  await expect(page.locator('[data-testid="generated-visual-fallback"]')).not.toContainText("while (true)");
  await expect(page.locator(".gen-visual-fallback-source")).toHaveCount(0);
  await expect(page.locator('[data-testid="answer-body"]')).not.toContainText("while (true)");
});

test("a script-only visualize fence recovers to the fallback without mounting", async ({ page }) => {
  // Malformed-source gate (F155): a fence whose entire content is a script
  // has no renderable body — it is recovered immediately into the readable
  // fallback, never mounted (and executed) as an empty sandbox.
  await mockStream(page, "Here you go:\n```visualize\n<script>document.title = 'x';</script>\n```");
  await page.goto("/");
  await send(page, "script only");

  await expect(page.locator('[data-testid="generated-visual-fallback"]')).toBeVisible({ timeout: 5_000 });
  await expect(page.locator("iframe")).toHaveCount(0);
  // The fallback note is short and readable; the script source is not shown.
  await expect(page.locator('[data-testid="generated-visual-fallback"]')).not.toContainText("document.title");
  await expect(page.locator('[data-testid="answer-body"]')).toContainText("Here you go:");
});

test("named form responses survive reopening and reach the next chat as data", async ({ page }) => {
  let conversation: Conversation | undefined;
  await page.route("**/api/conversations**", route => {
    const req = route.request();
    if (req.url().endsWith("/api/conversations")) {
      if (req.method() === "POST") conversation = JSON.parse(req.postDataJSON().json);
      return route.fulfill({ json: conversation ? [{ meta: conversation.meta }] : [] });
    }
    return route.fulfill({ json: req.method() === "GET" ? conversation : {} });
  });
  await mockStream(page, [
    "~~~visualize",
    '<form data-ruke="Compare algorithms">',
    '<label><input type="radio" name="choice" value="linear" required>Linear</label>',
    '<label><input type="radio" name="choice" value="binary">Binary</label>',
    '<textarea name="code"></textarea><textarea name="reason"></textarea>',
    '<label>Speed<input type="range" name="speed" min="0" max="10" value="3"></label>',
    '<select name="units" multiple><option>ms</option><option>steps</option></select>',
    '<input type="password" name="password"><input type="hidden" name="private" value="private">',
    '<button>Submit to chat</button></form>',
    "~~~",
  ].join("\n"));
  await page.goto("/");
  await send(page, "Algorithm practice");
  let frame = await visualFrame(page);
  const code = 'if (i < n) {\n  return "</script>";\n}';
  await frame.getByRole("button").click();
  await expect(frame.getByLabel("Linear")).toBeFocused();
  await frame.getByLabel("Binary").check();
  await frame.locator("[name=code]").fill(code);
  await frame.locator("[name=reason]").fill("It halves the search interval.");
  await frame.locator("[name=password]").fill("excluded");
  await frame.getByLabel("Speed").press("ArrowRight");
  await frame.locator("select").selectOption(["ms", "steps"]);
  await expect.poll(() => conversation?.messages.length).toBe(2);
  expect(conversation!.messages[1].vizState).toBeUndefined();
  await frame.getByRole("button").press("Enter");
  await expect.poll(() => conversation?.messages[1].vizState).toBeDefined();
  await page.reload();
  await page.getByText("Algorithm practice", { exact: true }).first().click();
  frame = await visualFrame(page);
  await expect(frame.getByLabel("Binary")).toBeChecked();
  await expect(frame.locator("[name=code]")).toHaveValue(code);
  await expect(frame.locator("[name=password]")).toHaveValue("");
  await expect(frame.getByLabel("Speed")).toHaveValue("4");
  await expect(frame.locator("select")).toHaveValues(["ms", "steps"]);
  expect(await frame.evaluate(() => (window as any).ruke.getStatus())).toBe("submitted");
  await expect(page.getByText("Submitted to this conversation")).toBeVisible();
  const result = page.waitForRequest("**/api/chat");
  await send(page, "Explain my choice");
  expect((await result).postDataJSON().visualize_context).toEqual([{
    id: expect.stringMatching(/^viz_/), kind: "submitted",
    data: { task: "Compare algorithms", fields: {
      choice: ["binary"], code: [code], reason: ["It halves the search interval."],
      speed: ["4"], units: ["ms", "steps"],
    } },
  }]);
});

test("a submit and immediate feedback request include the final state instead of the draft", async ({ page }) => {
  await mockStream(page, [
    "~~~visualize",
    '<button onclick="ruke.saveState({rate:1})">Save draft</button>',
    '<button onclick="ruke.submit({rate:3});ruke.sendMessage(\'Review my setting\')">Send for feedback</button>',
    "~~~",
  ].join("\n"));
  await page.goto("/");
  await send(page, "Choose a rate");
  const frame = await visualFrame(page);
  await frame.getByText("Save draft").click();
  const request = page.waitForRequest("**/api/chat");
  await frame.getByText("Send for feedback").click();
  const payload = (await request).postDataJSON();
  expect(payload.visualize_context).toEqual([{ id: expect.any(String), kind: "submitted", data: { rate: 3 } }]);
  expect(payload.messages.at(-1).content).toContain("Review my setting");
});

test("saveState during interaction does NOT reload the iframe", async ({ page }) => {
  // RC1 regression (F155): the first ruke.saveState() updates Message.vizState;
  // a reactive `initialState` would rebuild srcdoc and RELOAD the iframe
  // mid-drag — sliders snap back to HTML defaults and focus is lost. The
  // restored state is captured once at mount, so the live iframe survives.
  const visual = [
    '<div id="alive">init</div>',
    '<input id="slider" type="range" min="0" max="100" value="10">',
    "<script>",
    "window.__alive = true;",
    "document.getElementById('alive').textContent = 'mounted';",
    "const s = document.getElementById('slider');",
    "s.addEventListener('input', () => ruke.saveState({ value: Number(s.value) }));",
    "<\/script>",
  ].join("\n");
  await mockStream(page, "```visualize\n" + visual + "\n```");
  await page.goto("/");
  await send(page, "slider persistence");

  const frame = await visualFrame(page);
  await expect(frame.locator("#alive")).toHaveText("mounted");

  // Move the slider — the model script calls ruke.saveState on input.
  await frame.locator("#slider").evaluate((node: HTMLInputElement) => {
    node.value = "73";
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // The persisted state lands in the host (vizState entry exists)…
  await expect(page.locator('[data-testid="generated-visual"]')).toHaveAttribute("data-viz-id", /^viz_/);
  // …and the SAME iframe instance is still alive: the mount-time marker and
  // the current slider value survive — no reload, no snap-back to value="10".
  expect(await frame.evaluate(() => (window as any).__alive)).toBe(true);
  await expect(frame.locator("#slider")).toHaveValue("73");
});

test("the renderer-owned expand control grows the visual without remounting it", async ({ page }) => {
  // Brief §4: ONE shared expand/collapse control lives in the renderer (not the
  // model). Expanding uses viewport space and must NOT remount the iframe — the
  // mounted visualization, its state and animation position survive; collapse
  // (Escape) restores the inline frame.
  const visual = [
    '<div id="marker">state-A</div>',
    "<script>window.__marker = 'alive';<\/script>",
  ].join("\n");
  await mockStream(page, "```visualize\n" + visual + "\n```");
  await page.goto("/");
  await send(page, "expand probe");

  const frame = await visualFrame(page);
  await expect(frame.locator("#marker")).toHaveText("state-A");

  // Icon-only control, accessible name, top-right of the stage.
  const btn = page.locator(".gen-visual-expand");
  await expect(btn).toHaveCount(1);
  await expect(btn).toHaveAttribute("aria-label", "Expand visual");
  await expect(btn).toHaveAttribute("aria-expanded", "false");

  // Expand: the focused-view surface appears and the SAME iframe is retained.
  await btn.click();
  await expect(page.locator(".gen-visual-stage--expanded")).toHaveCount(1);
  await expect(btn).toHaveAttribute("aria-label", "Collapse visual");
  await expect(btn).toHaveAttribute("aria-expanded", "true");
  expect(await frame.evaluate(() => (window as any).__marker)).toBe("alive");
  await expect(frame.locator("#marker")).toHaveText("state-A");

  // Escape collapses back to the inline frame, state intact.
  await page.keyboard.press("Escape");
  await expect(page.locator(".gen-visual-stage--expanded")).toHaveCount(0);
  await expect(btn).toHaveAttribute("aria-expanded", "false");
  expect(await frame.evaluate(() => (window as any).__marker)).toBe("alive");
  await expect(frame.locator("#marker")).toHaveText("state-A");
});

test("the sandbox canvas blends with the conversation theme and keeps edge spacing", async ({ page }) => {
  // User-facing report (2026-12-10): inside the dark conversation the visual
  // painted an opaque white canvas and content touched all four edges while
  // every automated check stayed green. This pins the two pixel-level laws:
  // (a) the iframe element's used color-scheme matches the embedded root's
  //     used color-scheme (CSS Color Adjustment Level 1: a mismatch makes the
  //     browser paint an opaque canvas over `background: transparent`), and
  //     (b) the renderer-owned body padding keeps 12-16px from every edge.
  const visual = '<div id="edge-probe">content</div>';
  await mockStream(page, "```visualize\n" + visual + "\n```");
  await page.goto("/");
  await send(page, "theme blend probe");

  const iframe = page.locator(VISUAL_IFRAME).first();
  await expect(iframe).toBeVisible({ timeout: 15_000 });
  const frame = await visualFrame(page);

  // (a) Used color-scheme synchronization: the host theme is dark in tests,
  // so the iframe element must resolve to "dark" and the embedded root must
  // declare the SAME used scheme — never the default `normal` (light).
  const hostScheme = await iframe.evaluate((el) =>
    getComputedStyle(el).colorScheme,
  );
  expect(hostScheme).toBe("dark");
  const rootScheme = await frame.evaluate(() =>
    getComputedStyle(document.documentElement).colorScheme,
  );
  expect(rootScheme).toBe(hostScheme);

  // Pixel law: with the schemes matched, the computed canvas is the
  // conversation's own transparent surface — never an opaque #FFFFFF.
  const canvas = await frame.evaluate(() =>
    getComputedStyle(document.body).backgroundColor,
  );
  expect(canvas).toBe("rgba(0, 0, 0, 0)");

  // Theme change during an ACTIVE visual: V7 ships ONE theme (dark), so the
  // scheme pair must stay synchronized and the sandbox must keep its DOM
  // (no remount, so in-frame state survives appearance mutations).
  await page.evaluate(() => document.documentElement.setAttribute("data-density", "compact"));
  const hostScheme2 = await iframe.evaluate((el) => getComputedStyle(el).colorScheme);
  const rootScheme2 = await frame.evaluate(() =>
    getComputedStyle(document.documentElement).colorScheme,
  );
  expect(rootScheme2).toBe(hostScheme2);
  await expect(frame.locator("#edge-probe")).toHaveText("content");

  // (b) Renderer-owned spacing: 12-16px on all four edges of the embedded
  // body, using the design tokens, with no margin on the visual wrapper.
  const pad = await frame.evaluate(() => {
    const cs = getComputedStyle(document.body);
    return {
      top: parseFloat(cs.paddingTop),
      right: parseFloat(cs.paddingRight),
      bottom: parseFloat(cs.paddingBottom),
      left: parseFloat(cs.paddingLeft),
      margin: parseFloat(cs.marginTop),
    };
  });
  for (const edge of [pad.top, pad.right, pad.bottom, pad.left]) {
    expect(edge).toBeGreaterThanOrEqual(12);
    expect(edge).toBeLessThanOrEqual(16);
  }
  expect(pad.margin).toBe(0);

  await page.screenshot({ path: "test-results/visualize-blend.png", fullPage: true });
});

test("ordinary text streams immediately and the completed visual renders independently", async ({ page }) => {
  // Progressive streaming law (brief §4): prose appears as answer tokens
  // arrive (no buffering of the whole response), and the visual mounts on
  // fence close while the response is still generating trailing prose.
  const visual = '<div id="s">ok</div>';
  const content = "Lead prose.\n```visualize\n" + visual + "\n```\n" + "T".repeat(4000) + "\nTail prose.";
  // Pace frames in the PAGE context (~64 chars/120ms) through a live
  // ReadableStream Response: route.fulfill serializes its body over the
  // channel as one string, so a Node-side stream would deliver every byte at
  // once and measure no progressive streaming at all.
  await page.addInitScript((text) => {
    const native = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (!url.includes("/api/chat")) return native(input, init);
      const stream = new ReadableStream({
        start(controller) {
          const chunk = 64;
          let i = 0;
          const encoder = new TextEncoder();
          const tick = () => {
            if (i < text.length) {
              // Browser byte streams require Uint8Array chunks; a raw string
              // chunk reaches the app's TextDecoder.decode as a JS string.
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + chunk) } }] })}\n\n`));
              i += chunk;
              setTimeout(tick, 120);
            } else {
              controller.enqueue(encoder.encode("data: [DONE]\n\n"));
              controller.close();
            }
          };
          tick();
        },
      });
      return Promise.resolve(new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream", "x-decision-mode": "standard_chat" },
      }));
    };
  }, content);
  await page.goto("/");
  const box = page.locator("textarea").first();
  await box.click();
  await box.fill("stream probe");
  const tSend = Date.now();
  await box.press("Enter");
  // First visible prose — before the stream ends (~2s of paced frames).
  await expect(page.locator('[data-testid="answer-body"]')).toContainText("Lead prose.", { timeout: 4_000 });
  const tText = Date.now();
  // The visual mounts on fence close, mid-response (prose is not buffered).
  await expect(page.locator(VISUAL_IFRAME)).toBeVisible({ timeout: 8_000 });
  const tVisual = Date.now();
  await page.locator(ASSISTANT_DONE).first().waitFor({ timeout: 20_000 });
  const tDone = Date.now();
  expect(tText - tSend).toBeLessThan(tDone - tSend);
  expect(tVisual - tSend).toBeLessThan(tDone - tSend);
  await expect(page.locator('[data-testid="answer-body"]')).toContainText("Tail prose.");
});

test("an unterminated visualize fence exposes no partial HTML", async ({ page }) => {
  // The model's output ends mid-fence (truncated generation): the partial source
  // must never reach the DOM and no sandbox mounts.
  await mockStream(page, "Working on it:\n```visualize\n<div id=\"leak\">partial secret markup");
  await page.goto("/");
  await send(page, "truncated visual");

  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.locator('[data-testid="generated-visual"]')).toHaveCount(0);
  // The partial HTML source is not exposed anywhere in the answer.
  await expect(page.locator('[data-testid="answer-body"]')).not.toContainText("partial secret markup");
  // The prose before the fence still renders.
  await expect(page.locator('[data-testid="answer-body"]')).toContainText("Working on it:");
});

test("streaming draws inert milestones, then activates exactly one completed visual", async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = (url, init) => {
      if (!String(url).includes("/api/chat")) return original(url, init);
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          (window as any).chunk = (content: string) => {
            if (content) controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n"));
            else { controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n")); controller.close(); }
          };
        },
      }), { headers: { "Content-Type": "text/event-stream" } }));
    };
    (window as any).runs = 0;
    window.addEventListener("message", e => { if (e.data === "ran") (window as any).runs++; });
  });
  await page.goto("/");
  const box = page.locator("textarea").first();
  await box.fill("Draw");
  await box.press("Enter");
  await page.waitForFunction(() => !!(window as any).chunk);
  const push = (text: string) => page.evaluate(t => (window as any).chunk(t), text);
  await push('~~~visualize\n<svg viewBox="0 0 220 80"><circle cx="20" cy="20" r="12"/><te');
  const draft = page.frameLocator("iframe[title='Drawing visual']");
  await expect(draft.locator("circle")).toBeVisible();
  await push('xt x="42" y="30">Hello</text></svg><script>parent.postMessage("ran","*")</script>');
  await expect(draft.locator("text")).toHaveText("Hello");
  expect(await page.evaluate(() => (window as any).runs)).toBe(0);
  await push("\n~~~\n");
  await push("");
  await expect(page.locator(VISUAL_IFRAME)).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => (window as any).runs)).toBe(1);
});

test("background suspension preserves state and pauses animation work", async ({ page }) => {
  await mockStream(page, '~~~visualize\n<input value="original"><script>window.ticks=0;window.framesDrawn=0;setInterval(()=>ticks++,30);requestAnimationFrame(function draw(){framesDrawn++;requestAnimationFrame(draw)})</script>\n~~~');
  await page.goto("/");
  await send(page, "Animate");
  const frame = await visualFrame(page);
  await frame.locator("input").fill("kept");
  const counts = () => frame.evaluate(() => [(window as any).ticks, (window as any).framesDrawn]);
  await expect.poll(async () => (await counts())[1]).toBeGreaterThan(1);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    const now = Date.now;
    Date.now = () => now() + 60000;
  });
  await page.waitForTimeout(200);
  const paused = await counts();
  await page.waitForTimeout(3200);
  await expect(page.locator(VISUAL_IFRAME)).toBeVisible();
  expect(await counts()).toEqual(paused);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await counts())[1]).toBeGreaterThan(paused[1]);
  await expect(frame.locator("input")).toHaveValue("kept");
});

test("bare image references and Markdown resolve through the trusted asset route", async ({ page }) => {
  const urls: string[] = [];
  await page.route("**/api/visual-asset", route => {
    urls.push(route.request().postDataJSON().url);
    return route.fulfill({ json: { dataUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" } });
  });
  await mockStream(page, '<img data-asset="image:https://cdn.example/a.jpg" alt="Tree" onload="window.flag=1">\n\n![Flower](https://cdn.example/b.jpg)');
  await page.goto("/");
  await send(page, "Show both");
  const imgs = page.getByTestId("answer-body").locator("img.md-image");
  await expect(imgs).toHaveCount(2);
  await expect.poll(() => imgs.evaluateAll(nodes => nodes.every(img => (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
  expect(await page.evaluate(() => (window as any).flag)).toBeUndefined();
  expect([...new Set(urls)].sort()).toEqual(["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"]);
});

test("measured geometry, inverse scales and grouped content survive narrow views", async ({ page }) => {
  await mockStream(page, [
    "$$\\begin{aligned}p&=1/4\\\\q&=3/4\\end{aligned}$$",
    "", "~~~visualize",
    '<div class="viz-col"><svg width="100%" viewBox="0 0 640 160">',
    '<g transform="translate(40,20)"><rect id="a" width="140" height="60" class="viz-node"/></g>',
    '<ellipse id="b" cx="500" cy="50" rx="48" ry="30" class="viz-node"/>',
    '<g transform="translate(20,0)"><line id="edge" class="viz-connector"/></g>',
    '<text x="5" y="105" text-anchor="middle">An annotation</text>',
    '<text x="200" y="110">One</text><text x="201" y="110">Two</text></svg>',
    '<div class="viz-row"><button>Sample</button><output></output></div>',
    '<div><table class="viz-table"><tr><td><input value="Long value"></td><td><input value="Second entry"></td></tr></table></div></div>',
    '<script>const q=id=>document.getElementById(id);ruke.connect(q("edge"),q("a"),q("b"));',
    'const series=ruke.scale(-12,8,220,20);document.querySelector("button").onclick=()=>{document.querySelector("output").textContent=[series(-12),series(8),series.invert(80)].join(",")};</script>',
    "~~~",
  ].join("\n"));
  await page.goto("/");
  await send(page, "Compare these values");
  const frame = await visualFrame(page);
  await expect(page.locator(".katex-display .mtable")).toHaveCount(1);
  await expect(frame.locator("#edge")).toHaveAttribute("x1", "160");
  await expect(frame.locator("#edge")).toHaveAttribute("x2", "432");
  await frame.getByRole("button").click();
  await expect(frame.locator("output")).toHaveText("220,20,2");
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => frame.evaluate(() => {
    const [a,b,c] = [...document.querySelectorAll("text")].map(t=>t.getBoundingClientRect());
    const svg = document.querySelector("svg")!.getBoundingClientRect();
    return a.left>=svg.left && (b.top>=c.bottom || c.top>=b.bottom) &&
      svg.left>=0 && svg.right<=innerWidth && document.body.scrollWidth<=document.body.clientWidth;
  })).toBe(true);
});

test("offscreen visuals stop work and resume without restarting their scripts", async ({page}) => {
  const scene = '~~~visualize\n<div style="height:800px"></div><script>window.ticks=0; window.started=Math.random(); requestAnimationFrame(function frame(){ticks++;requestAnimationFrame(frame)})</script>\n~~~';
  await mockStream(page, [scene,scene,scene,scene].join("\n\n"));
  await page.goto("/");
  await send(page, "Several animations");
  const views = page.locator(VISUAL_IFRAME);
  await expect(views).toHaveCount(4);
  const first = await visualFrame(page);
  const sample = () => first.evaluate(() => [(window as any).started, (window as any).ticks]);
  await views.first().scrollIntoViewIfNeeded();
  await expect.poll(async ()=>(await sample())[1]).toBeGreaterThan(2);
  await views.last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const paused = await sample();
  await page.waitForTimeout(400);
  expect(await sample()).toEqual(paused);
  await views.first().scrollIntoViewIfNeeded();
  await expect.poll(async ()=>(await sample())[1]).toBeGreaterThan(paused[1]);
  expect((await sample())[0]).toBe(paused[0]);
});

test("sleeping visuals pause timer chains, retain pixels and respect cancellation", async ({page}) => {
  const scene = [
    "~~~visualize",
    '<div style="height:830px"><canvas width="720" height="360" style="width:360px"></canvas></div>',
    "<script>",
    'const ctx=document.querySelector("canvas").getContext("2d");',
    'ctx.fillStyle="#70acb8"; ctx.fillRect(24,22,215,60);ctx.fillText("Scale",300,60);',
    'window.calls=[0,0,0];',
    'function pulse(i){calls[i]++;window.chain=setTimeout(pulse,25,i)}',
    'pulse(0); window.loop=setInterval(i=>calls[i]++,25,1);',
    'setTimeout(function tick(){calls[2]++;setTimeout(tick,25)},25);',
    "</script>", "~~~",
  ].join("\n");
  await mockStream(page, [scene,scene,scene].join("\n\n"));
  await page.goto("/");
  await send(page, "Several clocks");
  const frame=await visualFrame(page);
  const sample=()=>frame.evaluate(()=>(window as any).calls as number[]);
  const canvas=frame.locator("canvas");
  // Scroll from the chat first. A paused offscreen frame cannot report
  // consecutive animation frames for Playwright's stability check.
  const host=page.locator(VISUAL_IFRAME).first();
  await host.scrollIntoViewIfNeeded();
  await canvas.scrollIntoViewIfNeeded();
  await expect.poll(async()=>Math.min(...await sample())).toBeGreaterThan(2);
  const pixels=await canvas.screenshot();
  await page.locator(VISUAL_IFRAME).last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const sleeping=await sample();
  await page.waitForTimeout(250);
  expect(await sample()).toEqual(sleeping);
  await frame.evaluate(()=>{
    clearInterval((window as any).chain);
    clearTimeout((window as any).loop);
  });
  await host.scrollIntoViewIfNeeded();
  await canvas.scrollIntoViewIfNeeded();
  await expect.poll(async()=>(await sample())[2]).toBeGreaterThan(sleeping[2]+2);
  expect((await sample()).slice(0,2)).toEqual(sleeping.slice(0,2));
  expect(await canvas.screenshot()).toEqual(pixels);
});

test("stroke checks keep text clear of transformed curves and disjoint paths", async ({ page }) => {
  await mockStream(page, [
    "~~~visualize", '<svg width="100%" viewBox="0 0 640 250">',
    '<g transform="translate(20 10) scale(1.2 1)"><path d="M 0 140 C 120 0 280 180 400 40" fill="none" stroke="red" stroke-width="8"/></g>',
    '<path d="M5 12 L14 5 M430 193 L560 193" fill="none" stroke="green" stroke-width="7"/>',
    '<text x="230" y="106">Velocity</text><text x="450" y="197">Pressure</text></svg>', "~~~"
  ].join("\n"));
  await page.goto("/");
  await send(page, "Annotate");
  const frame=await visualFrame(page);
  await expect.poll(()=>frame.evaluate(()=>{
    const [a,b]=Array.from(document.querySelectorAll("text"),el=>el.getBBox());
    const texts=[...document.querySelectorAll("text")];
    return a.width>0 && b.width>0 && texts.every(t=>{
      const r=t.getBoundingClientRect();
      return [...document.querySelectorAll("path")].every(path=>{
        const m=path.getScreenCTM()!.inverse();
        for(let x=r.left+1;x<r.right;x+=2) for(let y=r.top+1;y<r.bottom;y+=2) {
          if(path.isPointInStroke(new DOMPoint(x,y).matrixTransform(m))) return false;
        }
        return true;
      });
    });
  })).toBe(true);
});

test("a later ready signal cannot conceal a parse failure", async ({page}) => {
  await mockStream(page, '~~~visualize\n<button>Broken</button><script>const value = ;</script>\n~~~');
  await page.goto("/");
  await send(page, "Script error");
  await expect(page.getByTestId("generated-visual-fallback")).toBeVisible();
  await expect(page.getByTestId("answer-body")).not.toContainText("const value");
});

test("normal chat owns the scroll through a growing and shrinking visual", async ({page}) => {
  await mockStream(page, [
    "Above", "", "~~~visualize",
    '<main style="height:100vh"><section style="max-height:160px;overflow:auto"><div id="size" style="height:21500px">First</div>Last</section></main>',
    "~~~", "", "Below",
  ].join("\n"));
  await page.goto("/");
  await send(page, "Long document");
  const frame = await visualFrame(page);
  const host = page.locator(VISUAL_IFRAME);
  await expect.poll(() => host.evaluate(el=>el.clientHeight)).toBeGreaterThan(21500);
  await expect.poll(() => frame.evaluate(()=> {
    const section=document.querySelector("section")!;
    return section.scrollHeight<=section.clientHeight && document.body.scrollHeight<=innerHeight;
  })).toBe(true);
  await host.evaluate(el=>el.scrollIntoView({block:"center"}));
  await page.waitForTimeout(250);
  const top=await host.evaluate(el=>el.getBoundingClientRect().top);
  await page.mouse.move(page.viewportSize()!.width*.6,300);
  await page.mouse.wheel(0,450);
  await expect.poll(()=>host.evaluate(el=>el.getBoundingClientRect().top)).toBeLessThan(top-100);
  expect(await frame.evaluate(()=>scrollY+document.body.scrollTop)).toBe(0);
  await frame.locator("#size").evaluate(el=>el.style.height="80px");
  await expect.poll(() => host.evaluate(el=>el.clientHeight)).toBeLessThan(180);
});

test("empty SVG layers are diagnosed without disabling a later drawing", async ({page}) => {
  await mockStream(page, [
    "~~~visualize",
    '<svg role="img" width="100%" viewBox="0 0 420 160"><g></g><g></g></svg>',
    '<button>Load points</button>',
    '<script>document.querySelector("button").onclick=()=>document.querySelector("g").innerHTML=\'<circle cx="60" cy="40" r="8"/>\';</script>',
    "~~~"
  ].join("\n"));
  await page.goto("/");
  await send(page, "Graph");
  const frame=await visualFrame(page);
  await expect(frame.locator("[data-ruke-empty]")).toBeVisible();
  await frame.getByRole("button").click();
  await expect(frame.locator("circle")).toBeVisible();
  await expect(frame.locator("[data-ruke-empty]")).toHaveCount(0);
});

test("network labels, ports and numeric headings survive container changes", async ({page}) => {
  const boxes=Array.from({length:6},(_,i)=>
    '<g><rect x="'+i*85+'" y="20" width="100" height="50"/><text x="'+(i*85+8)+'" y="48">Station '+i+'</text></g>');
  const paths=boxes.slice(1).map((_,i)=>'<path stroke="gray" fill="none" d="M'+(i*85+50)+' 45h85"/>');
  await mockStream(page, [
    "~~~visualize", '<div class="viz-col"><div style="overflow:auto"><svg viewBox="0 0 550 100" style="width:100%;min-width:1300px">',
    ...boxes,...paths,"</svg></div>",
    '<div><table class="viz-table"><tr><th>Name</th><th>Time</th></tr><tr><td>L</td><td style="text-align:right">24</td></tr></table></div></div>',
    '<button onclick="const t=document.querySelector(\'table\');t.replaceWith(t.cloneNode(true))">Replace</button>', "~~~"
  ].join("\n"));
  await page.goto("/");
  await send(page, "Plan a rail journey");
  const frame=await visualFrame(page);
  const inspect=()=>frame.evaluate(()=>{
    const boxes=[...document.querySelectorAll("rect")].map(e=>e.getBoundingClientRect());
    const svg=document.querySelector("svg")!;
    const edges=[...document.querySelectorAll("path")].every((edge,i)=>
      [0,edge.getTotalLength()].every((d,j)=>{
        const p=edge.getPointAtLength(d).matrixTransform(edge.getScreenCTM()!);
        const b=boxes[i+j];
        return Math.min(Math.abs(p.x-b.left),Math.abs(p.x-b.right),Math.abs(p.y-b.top),Math.abs(p.y-b.bottom))<1;
      }));
    return {fit:svg.parentElement!.scrollWidth<=svg.parentElement!.clientWidth &&
      boxes.every((b,i)=>b.left>=0 && b.right<=innerWidth && boxes.slice(i+1).every(o=>o.left>=b.right || o.top>=b.bottom)),
      edges,rows:new Set(boxes.map(b=>b.top)).size};
  });
  await expect.poll(inspect).toEqual({fit:true,edges:true,rows:1});
  await frame.getByRole("button").click();
  await expect(frame.locator("th").last()).toHaveCSS("text-align","right");
  await page.setViewportSize({width:390,height:810});
  await expect.poll(async ()=>(await inspect()).rows).toBeGreaterThan(1);
  await expect.poll(inspect).toMatchObject({fit:true,edges:true});
  await page.setViewportSize({width:1450,height:920});
  await expect.poll(inspect).toEqual({fit:true,edges:true,rows:1});
});
