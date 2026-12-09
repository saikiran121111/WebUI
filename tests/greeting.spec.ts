import { test, expect } from "@playwright/test";

test("greeting reply stays local — no Research Trail card, no citation crash", async ({ page }) => {
  const unhandledErrors: string[] = [];
  page.on("pageerror", (err) => unhandledErrors.push(err.message));

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  // Selector migrated with the landing redesign: the hero composer's
  // placeholder is now "How can I help you today?".
  const input = page.locator("textarea[placeholder^='How can I help']");
  await input.waitFor({ state: "visible", timeout: 15000 });
  await input.fill("Hey there how are you");

  const send = page.getByTestId("send-button");
  await expect(send).toBeEnabled({ timeout: 15000 });
  await send.click();

  await page
    .getByText("Hey there how are you", { exact: true })
    .first()
    .waitFor({ state: "visible", timeout: 15000 });
  await page.waitForTimeout(45000);

  // 1) No sources popup / gate badge on an ordinary greeting (the trail
  // card testids now live inside the clickable processing-line popup).
  await expect(page.getByTestId("web-search-toggle")).toHaveCount(0);
  await expect(page.getByTestId("research-trail-card")).toHaveCount(0);
  await expect(page.getByTestId("research-trail-gate-badge")).toHaveCount(0);

  // 2) No citation marker pills leaked into the greeting reply.
  await expect(page.locator("a[data-citation]")).toHaveCount(0);

  // 3) The reply actually arrived (model is reachable, answer came back).
  const mainText = await page.locator("main").first().innerText();
  expect(mainText.length).toBeGreaterThan(40);

  // 4) No unhandled runtime errors (the citation walker crash).
  const crashes = unhandledErrors.filter((m) => /Cannot read properties of undefined/.test(m));
  expect(crashes).toEqual([]);
});