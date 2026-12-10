import { test, expect } from "@playwright/test";

/**
 * Live proof of the Reasoning Effort control: the dropdown in the composer
 * (Off / Low / Medium / High / Max) must drive the `reasoning_effort` field
 * of the POST /api/chat payload, and "off" must omit it entirely
 * (lib/chat/client.ts buildBody law). The turn is stopped as soon as the
 * request lands, releasing the shared inference slot quickly.
 */
async function sendAndCapture(page: import("@playwright/test").Page, text: string) {
  const reqPromise = page.waitForRequest(
    req => req.url().endsWith("/api/chat") && req.method() === "POST",
  );
  const input = page.locator("textarea").first();
  await input.click();
  await input.fill(text);
  await input.press("Enter");
  const req = await reqPromise;
  const stop = page.getByLabel("Stop generating");
  if (await stop.isVisible().catch(() => false)) await stop.click();
  return JSON.parse(req.postData()!);
}

test.describe("reasoning effort", () => {
  test("dropdown renders all five levels and Max reaches upstream", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("http://localhost:3000/");
    await page.waitForTimeout(1500);

    const toggle = page.getByTestId("effort-toggle");
    await toggle.click();
    const menu = page.getByRole("menu");
    await expect(menu.getByText("Reasoning effort")).toBeVisible();
    for (const label of ["Off", "Low", "Medium", "High", "Max"]) {
      await expect(menu.getByRole("menuitemradio", { name: label })).toBeVisible();
    }
    // The selected row carries the bullet marker (aria-checked).
    await expect(menu.getByRole("menuitemradio", { name: "Medium" })).toHaveAttribute(
      "aria-checked", "true",
    );

    await menu.getByRole("menuitemradio", { name: "Max" }).click();
    await expect(toggle).toHaveAttribute("aria-label", "Reasoning effort: Max");
    await expect(toggle.getByText("Max")).toBeVisible();

    const body = await sendAndCapture(page, "Reply with exactly: effort-max");
    expect(body.reasoning_effort).toBe("max");
  });

  test("Off omits reasoning_effort from the upstream payload", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("http://localhost:3000/");
    await page.waitForTimeout(1500);

    const toggle = page.getByTestId("effort-toggle");
    await toggle.click();
    await page.getByRole("menu").getByRole("menuitemradio", { name: "Off" }).click();
    await expect(toggle).toHaveAttribute("aria-label", "Reasoning effort: Off");

    const body = await sendAndCapture(page, "Reply with exactly: effort-off");
    expect(body.reasoning_effort).toBeUndefined();
  });
});
