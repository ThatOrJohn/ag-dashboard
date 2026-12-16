import { expect, test } from "@playwright/test";

test("About examples play once and allow replay and manual selection", async ({ page }) => {
  await page.goto("about/");
  await expect(page.getByRole("figure")).toHaveCount(2);
  for (const figure of await page.getByRole("figure").all()) {
    await figure.scrollIntoViewIfNeeded();
    await expect(figure).toHaveAttribute("data-step", "2", { timeout: 7000 });
    await figure.getByRole("button", { name: /Replay/ }).click();
    await expect(figure).toHaveAttribute("data-step", "0");
    await figure.locator("li button").nth(1).click();
    await expect(figure.locator("li button").nth(1)).toHaveAttribute("aria-pressed", "true");
  }
});

test("About examples allow instant steps with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("about/");
  await expect(page.getByRole("figure")).toHaveCount(2);
  await expect(page.getByRole("button", { name: /Replay/ })).toHaveCount(0);
  const map = page.getByRole("figure", { name: /Bell County/ });
  await map.getByRole("button", { name: /^Bell County/ }).click();
  await expect(map.locator("text")).toHaveCSS("opacity", "1");
  const chart = page.getByRole("figure", { name: /Texas cotton/ });
  await chart.getByRole("button", { name: /Reported progress/ }).click();
  await expect(chart.locator(".result")).toHaveCSS("opacity", "0");
  await chart.getByRole("button", { name: /USDA result/ }).click();
  await expect(chart.locator(".result")).toHaveCSS("opacity", "1");
});
