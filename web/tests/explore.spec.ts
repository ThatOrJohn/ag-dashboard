import { expect, test } from "@playwright/test";
import { loadLatest } from "../src/lib/data";

test("Explore counties filters the statewide map and links to matches", async ({ page }) => {
  await page.goto("./");
  const search = page.getByRole("combobox", { name: "Explore counties" });
  const panel = page.locator("#explore");
  const dim = page.locator("svg.map a.dimmed");
  const latest = loadLatest();
  const counties = Object.values(latest.counties);
  const blacklands = counties.filter(c => c.district === "blacklands");
  await search.fill("district:Black");
  await expect(panel.getByRole("option", { name: /Blacklands/ })).toBeVisible();
  await search.press("Enter");
  await expect(dim).toHaveCount(counties.length - blacklands.length);
  await expect(dim.first()).toHaveCSS("opacity", "0.14");
  await search.fill("district:Blacklands AND Bell");
  await search.press("Escape");
  await expect(panel.getByRole("status")).toHaveText("1 of 254 counties match");
  await panel.locator("summary").click();
  await expect(panel.getByRole("link", { name: "Bell County" })).toHaveAttribute("href", /county\/48027\/$/);
  await search.fill('district:"South Central"');
  await expect(dim).toHaveCount(counties.filter(c => c.district !== "south-central").length);
  await search.fill("zzzz");
  await expect(panel.getByRole("status")).toHaveText("0 of 254 counties match");
  await panel.getByRole("button", { name: "Clear search query" }).click();
  await expect(dim).toHaveCount(0);
  await expect(panel.locator("details")).toBeHidden();
});

test("Explorer suggestions dismiss before the expanded map", async ({ page }) => {
  await page.goto("./");
  const expand = page.locator("#expand");
  await expand.click();
  const search = page.getByRole("combobox", { name: "Explore counties" });
  await search.fill("district:Bla");
  await expect(search).toHaveAttribute("aria-expanded", "true");
  await search.press("Escape");
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await expect(expand).toHaveAttribute("aria-pressed", "true");
  await search.press("Escape");
  await expect(expand).toHaveAttribute("aria-pressed", "false");
});
