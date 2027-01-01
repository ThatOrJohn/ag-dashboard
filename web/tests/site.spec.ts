import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { loadDistrict, loadLatest, REGION } from "../src/lib/data";
import { buildStories, cottonHeadline, cottonStorySlug, droughtStorySlug, formatStoryValue, legacyStorySlugs } from "../src/lib/stories";
import { cattleStorySlug } from "../src/lib/local-stories/cattle";
import { turningPoints } from "../src/lib/stories/drought";
import type { ProgressCard } from "../src/lib/types";

// Must match astro.config.mjs (and its SITE_URL / SITE_BASE overrides).
const ORIGIN = `${process.env.SITE_URL || "https://thatorjohn.github.io"}${process.env.SITE_BASE || "/ag-dashboard/"}`;
const NASS = "This product uses the NASS API but is not endorsed or certified by NASS.";
const DISTRICTS = loadLatest().districts.map((d) => `district/${d.slug}/`);
const stories = buildStories();
const STORY_PAGES = stories.map(({ path }) => `stories/${path}/`);
const stateStory = (id: string) => stories.find(({ slug, area }) => slug === id && area.level === "state" && area.id === REGION)!;
const PAGES = ["", "county/48027/", ...DISTRICTS, "stories/", ...STORY_PAGES, "about/", "for/corn-sorghum/", "for/cotton/", "for/wheat/", "for/cattle-hay/", "for/land-water/"];

for (const p of PAGES) {
  test.describe(`/${p}`, () => {
    test("shows the NASS notice verbatim and the canonical URL", async ({ page }) => {
      await page.goto(p);
      await expect(page.getByRole("contentinfo")).toContainText(NASS);
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical).toBe(`${ORIGIN}${p}`);
    });

    for (const theme of ["light", "dark"] as const) {
      test(`passes axe in ${theme}`, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
        await page.goto(p);
        await expect(page.locator("html")).toHaveClass(theme === "dark" ? /dark/ : /^(?!.*dark).*$/);
        const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
        // Map county names and district labels are ink with a 3px paper halo (paint-order: stroke), so the
        // glyphs sit on paper, the same AA pair as body text. Axe measures SVG text against the county fill and
        // can't see the halo, so contrast on .county-name and .map-label only is excluded (docs/decisions/0005).
        const violations = r.violations
          .map((v) => ({ ...v, nodes: v.id === "color-contrast" ? v.nodes.filter((n) => !/county-name|map-label/.test(String(n.html))) : v.nodes }))
          .filter((v) => v.nodes.length);
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
      });
    }

    test("has no horizontal scroll", async ({ page }) => {
      await page.goto(p);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  });
}

test("the Texas screwworm card warns and expires on an open page", async ({ page }) => {
  const { screwworm } = loadLatest().texas;
  test.skip(!screwworm, "No screwworm snapshot was available at build time");
  if (!screwworm) return;
  const staleAt = Date.parse(screwworm.stale_at);
  const hideAt = Date.parse(screwworm.hide_at);
  await page.clock.install({ time: staleAt - 60_000 });
  await page.goto("");
  const card = page.getByRole("region", { name: "New World screwworm in Texas" });
  const warning = card.getByText("Stale data.");
  await expect(card).toBeVisible();
  await expect(warning).toBeHidden();
  await expect(card.getByRole("link", { name: "Texas movement restriction map" })).toBeVisible();
  await expect(card.getByRole("link", { name: "USDA weekly map of planned sterile fly releases" })).toBeVisible();

  await page.clock.fastForward(60_000);
  await expect(warning).toBeVisible();
  await page.clock.fastForward(hideAt - staleAt);
  await expect(card).toBeHidden();
  await page.reload();
  await expect(card).toBeHidden();
});

test("Texas map links a featured-district county to its card", async ({ page }) => {
  await page.goto("");
  const link = page.locator('svg.map a[href*="county/48491/"]');
  await expect(link).toHaveCount(1);
  await link.click();
  await expect(page).toHaveURL(/county\/48491\/$/);
  await expect(page.locator("h1")).toHaveText("Williamson County");
  await page.getByRole("link", {name: /Compare counties in Blacklands/}).click();
  await expect(page.locator("#c-48491")).toHaveAttribute("open", "");   // the map click opens the card
  await expect(page.locator("#c-48491")).toContainText("Rain, 7 days to");
});

test("the county map and conditions share the first desktop view", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "The mobile layout stacks the conditions and map");
  await page.setViewportSize({ width: 1366, height: 768 });
  for (const path of ["", "district/south-central/"]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const overview = page.locator(".overview");
    const map = overview.getByRole("region", {
      name: path ? /^County (drought )?map$/ : /^Texas county map$/,
    });
    const heading = overview.getByRole("heading", { level: 1 });
    await expect(map).toBeVisible();
    const mapBox = (await map.boundingBox())!;
    const titleBox = (await heading.boundingBox())!;
    expect(mapBox.x).toBeGreaterThan(titleBox.x);
    expect(mapBox.y + mapBox.height).toBeLessThanOrEqual(768);
    const drought = path ? loadDistrict("south-central").summary.drought : loadLatest().texas.drought;
    if (drought && !loadLatest().sources.usdm.stale) {
      await overview.getByRole("link", { name: /^Drought/ }).click();
      await expect(page).toHaveURL(/#drought-h$/);
    }
  }
});

test("the homepage links to one alphabetical comparison of every district", async ({ page }) => {
  await page.goto("");
  await page.getByRole("link", { name: "Compare Texas districts" }).click();
  await expect(page).toHaveURL(/#districts-h$/);
  const comparison = page.getByRole("region", { name: /District comparison/ });
  const districts = loadLatest().districts.map((d) => d.name).sort((a, b) => a.localeCompare(b, "en"));
  await expect(comparison.getByRole("link")).toHaveText(districts);
  await comparison.getByRole("link", { name: "Trans-Pecos" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trans-Pecos");
});

test("old story URLs refresh to the scoped canonical pages", async ({ request }) => {
  for (const slug of legacyStorySlugs) {
    const old = await request.get(`stories/${slug}/`);
    expect(old.ok()).toBe(true);
    const scoped = `stories/tx/${slug}/`;
    const target = new URL(scoped, ORIGIN).pathname;
    const html = await old.text();
    expect(html).toContain(`content="0;url=${target}"`);
    expect(html).toContain(`href="${ORIGIN}${scoped}"`);
    expect(html).toContain(`href="${target}"`);
    expect((await request.get(scoped)).ok()).toBe(true);
  }
});

test("district stories are linked from the district and use their own share image", async ({ page, request }) => {
  const built = stories.find(({ area, slug }) => area.level === "district" && area.id === "blacklands" && slug === droughtStorySlug)!;
  test.skip(!built.story, "Blacklands drought data is stale on this build");
  await page.goto("stories/");
  await expect(page.getByRole("link", { name: built.story!.title })).toHaveCount(0);
  await page.goto("district/blacklands/");
  await page.getByRole("navigation", { name: "Stories", exact: true }).getByRole("link", { name: built.story!.title }).click();
  await expect(page).toHaveURL(new RegExp(`/stories/${built.path}/$`));
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  const ogPath = new URL(image!).pathname;
  expect(ogPath).toContain(`/og/${built.image}.png`);
  const response = await request.get(ogPath);
  expect(response.headers()["content-type"]).toContain("image/png");
  const visual = built.story!.visual;
  if (visual.kind !== "drought") throw new Error("expected a drought story");
  await expect(page.locator(".dflip-counties g")).toHaveCount(visual.fips.length);
});

test("the drought story replays every weekly county map with a scrubbable timeline", async ({ page }) => {
  const { story } = stateStory(droughtStorySlug);
  test.skip(!story, "Drought Monitor data is stale on this build");
  const { visual, frames, chapters } = story!;
  if (visual.kind !== "drought") throw new Error("expected a drought story");
  const fill = (c: string) => (c === "-" ? "f-none" : c === "?" ? "f-unavailable" : "f-d" + c);
  await page.clock.install();
  await page.goto("");
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Stories" }).click();
  await page.getByRole("link", { name: story!.title }).click();
  const stage = page.locator("#story-player");
  const slider = stage.getByRole("slider", { name: "Map week" });
  const expectWeek = async (index: number) => {
    await expect(stage.locator("time[data-story-date]")).toHaveAttribute("datetime", frames[index].date!);
    await expect(slider).toHaveValue(String(index));
    await expect(stage.locator("[data-dflip-d1]")).toHaveText(formatStoryValue(frames[index].values[0], "percent"));
    // Spot-check that the map itself changed: every county group carries this week's category.
    const classes = await stage.locator(".dflip-counties g").evaluateAll((gs) => gs.map((g) => [Number((g as SVGGElement).dataset.i), g.getAttribute("class")] as const));
    for (const [i, cls] of classes) expect(cls).toBe(fill(visual.maps[index][i]));
  };
  await expectWeek(0);
  await stage.getByRole("button", { name: "Play" }).click();
  await page.clock.runFor(story!.frameMs + 10);
  await expectWeek(1);
  await stage.getByRole("button", { name: "Pause" }).click();
  await page.clock.runFor(story!.frameMs * 3);
  await expectWeek(1);

  const peak = chapters.find(({ label }) => label === "Most drought")!;
  await stage.getByRole("button", { name: "Most drought" }).click();
  await expect(stage.getByRole("button", { name: "Most drought" })).toHaveAttribute("aria-pressed", "true");
  await expectWeek(peak.frame);
  await expect(stage.locator("[data-story-caption]")).toHaveText(frames[peak.frame].caption);
  // The maps differ between the start and the peak, so the animation shows a real change.
  expect(visual.maps[peak.frame]).not.toEqual(visual.maps[0]);
  await slider.press("End");
  await expectWeek(frames.length - 1);
  await expect(stage.getByRole("button", { name: "Replay" })).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(stage.locator(".dflip-counties g").first()).toHaveCSS("transition-duration", "0s");
});

test("the drought story is readable and links onward without JavaScript", async ({ browser }) => {
  const { story } = stateStory(droughtStorySlug);
  test.skip(!story, "Drought Monitor data is stale on this build");
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    await page.goto(`stories/${stateStory(droughtStorySlug).path}/`);
    await expect(page.getByRole("heading", { name: story!.takeaway.title })).toBeVisible();
    await expect(page.getByRole("button", { name: "Play" })).toHaveCount(0);
    await page.getByText("See all figures").click();
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(story!.frames.length + 1);
  } finally {
    await page.close();
  }
});

test("the rain story fills each gauge to the published totals", async ({ page }) => {
  await page.goto("stories/");
  await page.getByRole("link", { name: "Five weeks of rain, two very different starts" }).click();
  const stage = page.locator("#story-player");
  await stage.getByRole("button", { name: "Downpour" }).click();
  await expect(stage.locator("[data-today]").nth(1)).toHaveText("2.11 in today");
  await stage.getByRole("button", { name: "Final totals" }).click();
  await expect(stage.locator("[data-story-share]")).toHaveText(["5.47 in", "5.02 in", "0.97 in"]);
  await page.getByRole("navigation", { name: "Current district conditions" }).getByRole("link", { name: "Blacklands" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Blacklands");
});

test("the cotton story races each season and is featured only when the pace differs", async ({ page }) => {
  const built = stateStory(cottonStorySlug);
  await page.goto("stories/");
  const featured = page.locator(".featured").filter({ has: page.locator(`a[href$="/${built.path}/"]`) });
  await expect(featured).toHaveCount(built.featured ? 1 : 0);
  await page.goto(`stories/${built.path}/`);
  if (!built.story) {
    await expect(page.locator("#story-player")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Cotton dashboard" })).toBeVisible();
    return;
  }
  const { frames, series } = built.story;
  const stage = page.locator("#story-player");
  await expect(stage.locator("[data-lane]")).toHaveCount(series.length);
  await stage.getByRole("button", { name: "End of November" }).click();
  await expect(stage.locator("[data-story-share]")).toHaveText(frames.at(-1)!.values.map((v) => formatStoryValue(v, "percent")));
  await page.getByRole("link", { name: "All stories" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Stories");
});

for (const { path, story } of stories) {
  if (!story || story.visual.kind === "drought" || story.visual.kind === "flyover") continue;
  test(`the ${path} story's readout follows every chapter`, async ({ page }) => {
    await page.goto(`stories/${path}/`);
    const stage = page.locator("#story-player");
    for (const { frame, label } of story.chapters) {
      await stage.getByRole("group", { name: "Story chapters" }).getByRole("button", { name: label, exact: true }).click();
      await expect(stage.getByRole("slider")).toHaveValue(String(frame));
      await expect(stage.locator("[data-story-share]").first()).toHaveText(formatStoryValue(story.frames[frame].values[0], story.series[0].unit));
      await expect(stage.locator("[data-story-caption]")).toHaveText(story.frames[frame].caption);
    }
  });
}

test("on a laptop screen every story's player and controls fit without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const { path, story } of stories) {
    if (!story) continue;
    await page.goto(`stories/${path}/`);
    const controls = page.locator("[data-story-controls]");
    await expect(controls).toBeVisible();
    const box = (await controls.boundingBox())!;
    expect(box.y + box.height, path).toBeLessThanOrEqual(800);
    if (story.visual.kind === "flyover") {
      const stops = await page.getByRole("group", { name: "Flyover route" }).getByRole("button").evaluateAll((buttons) =>
        buttons.map((button) => {
          (button as HTMLButtonElement).click();
          return { name: button.textContent, bottom: document.querySelector("[data-story-controls]")!.getBoundingClientRect().bottom };
        }));
      for (const { name, bottom } of stops) {
        expect(bottom, `${path} · ${name}`).toBeLessThanOrEqual(800);
      }
    }
  }
});

test("the calf replay keeps its tags, pens and controls in place across sale weeks", async ({ page }, testInfo) => {
  const { story, path } = stateStory(cattleStorySlug);
  test.skip(!story, "The calf story requires current auction data");
  const viewport = testInfo.project.name === "phone" ? { width: 390, height: 760 } : { width: 1024, height: 768 };
  await page.setViewportSize(viewport);
  await page.goto(`stories/${path}/`);
  const controls = page.locator("[data-story-controls]");
  await expect(controls).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const layouts = await page.locator("#story-player").evaluate((player) => {
    const slider = player.querySelector<HTMLInputElement>("[data-story-slider]")!;
    const tracked = [...player.querySelectorAll(".tag, .herd, [data-story-controls], .stl")];
    return Array.from({ length: Number(slider.max) + 1 }, (_, frame) => {
      slider.valueAsNumber = frame;
      slider.dispatchEvent(new Event("input"));
      return tracked.map((element) => element.getBoundingClientRect().toJSON());
    });
  });
  for (const [frame, layout] of layouts.entries()) {
    expect(layout, `sale week ${frame + 1}`).toEqual(layouts[0]);
  }
  const box = (await controls.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
});

test("every story builder keeps its captions and table rows in range", () => {
  for (const { story } of stories) {
    if (!story) continue;
    expect(story.chapters.length).toBeGreaterThan(0);
    for (const { frame } of story.chapters) expect(frame).toBeLessThan(story.frames.length);
    for (const i of story.tableFrames ?? []) expect(i).toBeLessThan(story.frames.length);
    for (const f of story.frames) expect(f.values).toHaveLength(story.series.length);
    expect(story.frames.every((f) => f.caption.length > 0)).toBe(true);
  }
});

test("the cotton headline requires fresh harvest figures and a five-point gap", () => {
  const snapshot = loadLatest();
  snapshot.sources.nass.stale = false;
  const harvest = { stage: "harvested", pct: 65, last_week: null, last_year: null, avg_5yr: 60 as number | null };
  const progress: ProgressCard = {
    status: "fresh", level: "state", last_report: "2026-11-15", week_ending: "2026-11-15", stages: [harvest],
  };

  expect(cottonHeadline(progress, snapshot.sources.nass)?.ahead).toBe(true);
  harvest.pct = 55;
  expect(cottonHeadline(progress, snapshot.sources.nass)?.ahead).toBe(false);
  harvest.pct = 64;
  expect(cottonHeadline(progress, snapshot.sources.nass)).toBeNull();
  harvest.pct = 96;
  expect(cottonHeadline(progress, snapshot.sources.nass)).toBeNull();
  harvest.pct = 65;
  harvest.avg_5yr = null;
  expect(cottonHeadline(progress, snapshot.sources.nass)).toBeNull();
  harvest.avg_5yr = 60;
  progress.status = "out_of_season";
  expect(cottonHeadline(progress, snapshot.sources.nass)).toBeNull();
  progress.status = "fresh";
  snapshot.sources.nass.stale = true;
  expect(cottonHeadline(progress, snapshot.sources.nass)).toBeNull();
});

test("drought turning points alternate and skip small wiggles", () => {
  expect(turningPoints([50, 20, 60, 55, 70, 30, 40], 25)).toEqual([{ i: 1, kind: "low" }, { i: 4, kind: "high" }]);
  expect(turningPoints([50, 45, 55, 48], 25)).toEqual([]);
});

test("every district has a page, and the Texas map links counties outside the featured districts", async ({ page }) => {
  expect(DISTRICTS).toHaveLength(15);
  await page.goto("");
  // Lubbock County, Southern High Plains: not a featured district.
  const link = page.locator('svg.map a[href*="county/48303/"]');
  await expect(link).toHaveCount(1);
  await link.click();
  await expect(page.locator("h1")).toHaveText("Lubbock County");
  await page.getByRole("link", {name: /Compare counties in Southern High Plains/}).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Southern High Plains");
  await expect(page.locator(".eyebrow").first()).not.toContainText("featured district");
  await expect(page.locator("#c-48303")).toHaveAttribute("open", "");
});

test("district section links follow the sections present on each district page", async ({ page }) => {
  for (const path of DISTRICTS) {
    await page.goto(path);
    const nav = page.getByRole("navigation", { name: "On this page" });
    const sections = await page.locator("main > section[aria-labelledby] > h2").evaluateAll(
      (headings) => headings.map((heading) => `#${heading.id}`),
    );
    const links = await nav.getByRole("link").evaluateAll((items) => items.map((item) => item.getAttribute("href")));
    expect(links, path).toEqual(sections);
  }
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: /^Counties/ }).click();
  await expect(page).toHaveURL(/#co-h$/);
  await expect(page.getByRole("heading", { name: "Counties", exact: true })).toBeInViewport();
});

test("the header links to topics and lists all districts in the menu", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("");
  await expect(page.locator(".nav .topic")).toHaveCount(5);
  await page.locator(".nav-menu summary").click();
  const menu = page.locator(".nav-menu-list");
  await expect(menu.getByRole("link", { name: "Blacklands" })).toBeVisible();
  // A click outside the menu or Escape closes it; Escape returns focus to the toggle.
  await page.getByRole("heading", { level: 1 }).click();
  await expect(menu).toBeHidden();
  await page.locator(".nav-menu summary").click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.locator(".nav-menu summary")).toBeFocused();
  await page.locator(".nav-menu summary").click();
  await menu.getByRole("link", { name: "Northern High Plains" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Northern High Plains");
});

test("theme toggle switches and remembers", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("");
  await page.getByRole("button", { name: "Switch color theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("ships a 404 page at the site root for GitHub Pages", async ({ page }) => {
  await page.goto("404/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The cows got out.");
  await expect(page.locator("main")).toContainText("404 · Page not found");
  await expect(page.getByRole("link", { name: "Back to the Texas overview" })).toHaveAttribute("href", new URL(ORIGIN).pathname);
  await expect(page.getByRole("contentinfo")).toContainText(NASS);
});

test("the 404 herd can pause and respects reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("404/");
  const scene = page.locator("main svg");
  const states = () => scene.evaluate((svg) => [...new Set(svg.getAnimations({ subtree: true }).map(a => a.playState))]);
  await expect.poll(states).toEqual(["running"]);
  await page.getByRole("button", { name: "Pause herd" }).click();
  await expect.poll(states).toEqual(["paused"]);
  await page.getByRole("button", { name: "Resume herd" }).click();
  await expect.poll(states).toEqual(["running"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(states).toEqual([]);
  await expect(page.locator("main button")).toBeHidden();
});

test("district map click opens the county card", async ({ page }) => {
  await page.goto("district/blacklands/");
  await page.locator('svg.map a[href="#c-48331"]').click();
  await expect(page.locator("#c-48331")).toHaveAttribute("open", "");
});

test("persona pages follow card_order", async ({ page }) => {
  await page.goto("for/cattle-hay/");
  const h2 = await page.locator("main h2").allTextContents();
  expect(h2.slice(0, 4)).toEqual(["Cattle markets", "Edwards Plateau sheep and goats", "Pasture", "Drought"]);
  await page.goto("");
  await page.getByRole("navigation", { name: "Views by what you raise" }).getByRole("link", { name: "Cattle & Hay" }).click();
  await expect(page).toHaveURL(/for\/cattle-hay\/$/);
});

test("the weekly San Angelo sheep and goat market appears on Cattle & Hay and Edwards Plateau", async ({ page }) => {
  const market = loadLatest().markets.find((m) => m.slug === 2014)!;
  await page.goto("for/cattle-hay/");
  const section = page.getByRole("region", { name: "Edwards Plateau sheep and goats" });
  await expect(section.getByRole("link", { name: "USDA AMS Market News" })).toHaveAttribute("href", /viewReport\/2014$/);
  if (market.stale) {
    await expect(section.getByText(/No recent report/)).toBeVisible();
    await expect(section.getByRole("table")).toHaveCount(0);
  } else if (market.series?.length) {
    await expect(section.getByRole("columnheader", { name: "$/cwt" })).toBeVisible();
    await expect(section.getByRole("rowheader")).toHaveCount(market.series.length);
  }
  await page.goto("district/edwards-plateau/");
  await expect(page.getByRole("region", { name: "Sheep and goat market" })).toBeVisible();
  await page.goto("for/wheat/");
  await expect(page.getByRole("heading", { name: /Sheep and Goat Auction/ })).toHaveCount(0);
});

test("every page has a 1200x630 share image", async ({ page, request }) => {
  for (const p of PAGES) {
    await page.goto(p);
    const url = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(url!.startsWith(`${ORIGIN}og/`)).toBe(true);
    expect(url).toMatch(/\/og\/[\w-]+\.png\?v=\d+$/);
    const local = url!.slice(ORIGIN.length).replace(/\?.*$/, "");
    const res = await request.get(local);
    expect(res.status(), local).toBe(200);
    const png = await res.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  }
});

test("the header is one row on every page and screen width", async ({ page }) => {
  for (const width of [1920, 1440, 1280, 1279, 1101, 1024, 700, 640, 540, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["", "district/east-texas-north/", "stories/", "about/"]) {
      await page.goto(path);
      const fit = await page.locator(".masthead-row").evaluate((row) => {
        const [brand, nav] = [row.querySelector(".brand")!, row.querySelector(".nav")!].map((el) => el.getBoundingClientRect());
        return { oneRow: Math.abs(brand.top + brand.height / 2 - (nav.top + nav.height / 2)) < 2,
          inside: nav.right <= row.getBoundingClientRect().right, scroll: document.documentElement.scrollWidth <= innerWidth };
      });
      expect(fit, `${width}px ${path || "home"}`).toEqual({ oneRow: true, inside: true, scroll: true });
    }
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("about/");
  await page.locator(".nav-menu summary").click();
  await page.locator(".nav-menu-list").getByRole("link", { name: "All of Texas" }).click();
  await expect(page).toHaveURL(/\/ag-dashboard\/$/);
});

test("on narrow screens the districts fold into a menu that works", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 800 });
  await page.goto("");
  await expect(page.locator(".nav .topic").first()).toBeHidden();
  await page.locator(".nav-menu summary").click();
  await page.locator(".nav-menu-list").getByRole("link", { name: "East Texas South" }).click();
  await expect(page).toHaveURL(/district\/east-texas-south\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("East Texas South");
});

test("district weather strip shows past days and a labeled forecast, with a table of every day", async ({ page }, testInfo) => {
  await page.goto("district/blacklands/");
  await page.getByRole("link", { name: "Temperature and rain" }).click();
  await expect(page).toHaveURL(/#wx-h$/);
  const fig = page.locator("figure.wx");
  const plot = fig.getByRole("img");
  await expect(plot).toHaveAttribute("aria-label", /Daily high and low temperature and rain in Blacklands\. The \d+ days through [A-Z][a-z.]+ \d+(?:, \d{4})?: highs/);
  const key = fig.getByRole("list", { name: "Chart key" });
  await expect(key.getByText(/^Forecast · [A-Z]/)).toBeVisible();
  await expect(key.getByText(/^Not yet reported · [A-Z]/)).toBeVisible();
  await expect(plot.locator("text").filter({ hasText: /Pending|Forecast/ })).toHaveCount(0);
  await expect(fig).toContainText("nClimGrid-Daily");
  await expect(fig).toContainText("National Weather Service");
  await expect(fig).toContainText("Not yet reported");
  const weather = loadDistrict("blacklands").weather;
  const normalDays = weather?.days.filter((day) => day.normal_hi_f != null && day.normal_lo_f != null) ?? [];
  const normalBandCount = normalDays.length > 1 ? 1 : 0;
  await expect(fig.locator(".wx-normal")).toHaveCount(normalBandCount);
  await expect(fig.getByText("Normal high to low, 1991–2020", { exact: true })).toHaveCount(normalBandCount);
  const rows = fig.locator("tbody tr");
  expect(await rows.count()).toBeGreaterThan(30);
  await fig.getByText("Daily weather values").click();
  await expect(rows.filter({ hasText: "(forecast)" }).first()).toBeVisible();
  // The days since NOAA's newest: each one is a rain estimate or not yet reported, and estimates say so.
  await expect(rows.filter({ hasText: /\((not yet reported|rain estimate)\)/ }).first()).toBeVisible();
  if (await rows.filter({ hasText: "(rain estimate)" }).count()) {
    await expect(key.getByText("Rain estimate", { exact: true })).toBeVisible();
    await expect(fig).toContainText("Stage IV");
    await expect(rows.filter({ hasText: "(rain estimate)" }).first()).toContainText("(est.)");
  }
  // Read the date using the project's input method.
  const observed = plot.locator('.wx-hit[data-k="observed"]').nth(10);
  if (testInfo.project.name === "phone") {
    await observed.tap();
  } else {
    await observed.hover();
  }
  const tip = fig.locator(".wx-tip");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("high");
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
});

test("About says the site is free, built from public data, and a personal project", async ({ page }) => {
  await page.goto("about/");
  await expect(page.getByRole("heading", { name: "Free, from public data" })).toBeVisible();
  await expect(page.locator("main")).toContainText("no ads, no sign-up, no subscriptions");
  await expect(page.locator("main")).toContainText("NOAA NCEI nClimGrid-Daily");
  await expect(page.locator("main")).toContainText("a personal project by");
});

test("no page mentions Open-Meteo", async ({ page }) => {
  for (const p of ["", "district/blacklands/", "about/", "for/cattle-hay/"]) {
    await page.goto(p);
    await expect(page.locator("body")).not.toContainText(/open-meteo/i);
  }
});

test("district rain since Jan. 1 shows the chart and month table when the data is available", async ({ page }) => {
  await page.goto("district/blacklands/");
  const fig = page.locator("figure.sr");
  const { season_rain } = loadDistrict("blacklands");
  if (loadLatest().sources.nclimgrid.stale || !season_rain) {
    await expect(fig).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Rain since Jan. 1" })).toHaveCount(0);
    return;
  }
  await expect(fig.getByRole("img")).toHaveAttribute("aria-label", /Rain since Jan\. 1 in Blacklands, in inches\. Since Jan\. 1, the district has had about [\d.]+ in of rain through/);
  await expect(fig).toContainText("Typical range (middle 80% of years)");
  await fig.getByText("Month by month").click();
  await expect(fig.locator("tbody tr")).toHaveCount(12);
  await fig.locator("svg").scrollIntoViewIfNeeded();
  const box = (await fig.locator("svg").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await expect(fig.locator(".sr-tip")).toContainText("normal");
});

test("district land cover lists classes, labels them satellite-classified, and compares crops only", async ({ page }) => {
  await page.goto("district/blacklands/");
  const card = page.locator(".mix-card");
  await expect(card.getByRole("heading")).toHaveText(/What covers the land, \d{4}/);
  await expect(card).toContainText("satellite-classified");
  await expect(card.locator("tbody tr").first()).toContainText("%");
  // The "Since" column appears only once every county has an earlier year (the backfill fills in over runs).
  if (await card.getByRole("columnheader", { name: /^Since \d{4}$/ }).count()) {
    await expect(card.getByRole("row", { name: /Grassland and pasture/ })).toContainText("not compared");
    await expect(card.getByRole("row", { name: /^Corn/ })).toContainText(/[+−]?[\d,]+ ac/);
  }
});

test("county cards show their satellite figures when available", async ({ page }) => {
  const { counties } = loadDistrict("blacklands");
  const cropCounty = counties.find((c) => c.annual?.crop_mix?.since)
    ?? counties.find((c) => c.annual?.crop_mix);
  if (cropCounty) {
    const mix = cropCounty.annual!.crop_mix!;
    await page.goto(`district/blacklands/#c-${cropCounty.fips}`);
    const card = page.locator(`#c-${cropCounty.fips}`);
    const table = card.getByRole("table", { name: "Crop mix" });
    await expect(table.getByRole("columnheader", { name: `${mix.year} acres` })).toBeVisible();
    if (mix.since) {
      await expect(table.getByRole("columnheader", { name: `${mix.since} acres` })).toBeVisible();
    }
    await expect(table.locator("tbody tr")).toHaveCount(mix.classes.length);
    await expect(card.getByRole("link", { name: /Cropland Data Layer/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }

  const rangeCounty = counties.find((c) => c.annual?.rangeland?.cover?.now.ltr != null);
  if (rangeCounty) {
    await page.goto(`district/blacklands/#c-${rangeCounty.fips}`);
    const card = page.locator(`#c-${rangeCounty.fips}`);
    const table = card.getByRole("table", { name: "Rangeland cover" });
    await expect(table.getByRole("rowheader", { name: "Litter" })).toBeVisible();
    await expect(card.getByRole("link", { name: "Rangeland Analysis Platform, USDA ARS" })).toBeVisible();
  }
});

test("county search switches counties by clicking a result", async ({ page }) => {
  await page.goto("county/48027/");
  await page.getByRole("searchbox").fill("Trav");
  await page.locator("#results").getByRole("link", { name: "Travis County" }).click();
  await expect(page.locator("h1")).toHaveText("Travis County");
});

test("county search, save and remove on this device", async ({page})=>{
  await page.goto("");
  const search=page.getByRole("searchbox");
  await search.fill("Bell");
  await search.press("Enter");
  await expect(page.locator("h1")).toHaveText("Bell County");
  await page.getByRole("button",{name:/Save county/}).click();
  await page.goto("");
  await page.locator("#favorites a").click();
  await page.getByRole("button",{name:/Remove/}).click();
  await page.reload();
  await expect(page.locator("#favorites a")).toHaveCount(0);
  await expect(page.getByRole("button",{name:/Save county/})).toBeVisible();
});

test("map layers survive reload and expand with keyboard dismissal",async({page})=>{
  await page.goto("");
  const select=page.getByLabel("Map layer");
  const link=page.locator('svg.map a[data-fips="48027"]');
  const original=await link.getAttribute("aria-label");
  for(const id of await select.locator("option").evaluateAll(opts=>opts.slice(1).map(o=>(o as HTMLOptionElement).value))){
    await select.selectOption(id);
    await expect(page).toHaveURL(new RegExp("layer="+id));
    await page.reload();
    await expect(select).toHaveValue(id);
    await expect(page.locator("#replay")).toBeVisible({visible:loadLatest().map_history?.includes(id) ?? false});
    await expect(link).toHaveAttribute("aria-label",/^Bell County: /);
    await expect(page.locator(".layer-key")).toBeVisible();
  }
  await select.selectOption("drought");
  await expect(link).toHaveAttribute("aria-label",original!);
  await page.getByRole("button",{name:"Expand",exact:true}).click();
  await expect(page.getByRole("button",{name:"Close",exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Expand",exact:true})).toBeVisible();
});

test("district sorting and gross calf value",async({page})=>{
  await page.goto("");
  const sort=page.locator(".district-table thead button").first();
  await sort.click();
  await expect(page.locator(".district-table tbody a").first()).toHaveText("Upper Coast");
  const card=page.locator("#calves");
  if(!await card.count()) return;
  await card.locator("summary").click();
  const price=Number(await card.locator("select").inputValue());
  const weight=Number(await card.getByLabel(/Average weight/).inputValue());
  await card.getByLabel("Head").fill("2");
  await expect(card.locator("output")).toContainText((2*weight*price/100).toLocaleString("en-US",{style:"currency",currency:"USD"}));
  await card.getByLabel(/Average weight/).fill("900");
  await expect(card.locator("output")).toContainText("Enter whole head");
});

test("map history follows the selected layer, date and expanded view", async ({ page }) => {
  const ids = loadLatest().map_history ?? [];
  test.skip(!ids.length, "No additional archives in this snapshot");
  await page.goto("");
  const select = page.getByLabel("Map layer");
  const slider = page.locator("#map-date");
  const history = page.locator("#replay");
  const labels = () => page.locator("svg.map a").evaluateAll(nodes => nodes.map(n => n.getAttribute("aria-label")));
  for (const id of ids) {
    await select.selectOption(id);
    const current = await labels();
    await history.click();
    await expect(slider).toBeVisible();
    await expect(select).toHaveValue(id);
    await expect(page.locator("#next")).toBeDisabled();
    await slider.press("Home");
    await expect(page.locator("#previous")).toBeDisabled();
    await expect(page).toHaveURL(/date=\d{4}/);
    const first = await labels();
    const date = await slider.getAttribute("aria-valuetext");
    await page.reload();
    await expect(slider).toHaveValue("0");
    await expect(slider).toHaveAttribute("aria-valuetext", date!);
    expect(await labels()).toEqual(first);
    await page.locator("#next").click();
    await expect(slider).toHaveValue("1");
    await page.locator("#expand").click();
    await expect(slider).toHaveValue("1");
    await page.keyboard.press("Escape");
    await page.locator("#previous").click();
    await expect(slider).toHaveValue("0");
    await history.click();
    await expect(slider).toBeHidden();
    await expect(page).not.toHaveURL(/date=/);
    expect(await labels()).toEqual(current);
  }
});

test("an archive request failure leaves the current layer available for retry", async ({ page }) => {
  const id = loadLatest().map_history?.[0];
  test.skip(!id, "No additional archives in this snapshot");
  if (!id) return;
  await page.route(`**/map-${id}.json`, route => route.abort(), { times: 1 });
  await page.goto(`?layer=${id}`);
  await page.locator("#replay").click();
  await expect(page.locator(".map-status")).toContainText("try again");
  await expect(page.getByLabel("Map layer")).toHaveValue(id);
  await expect(page.locator("#timeline")).toBeHidden();
  await page.locator("#replay").click();
  await expect(page.locator("#timeline")).toBeVisible();
  await expect(page.locator(".map-status")).toBeEmpty();
});

test("the drought archive restores a dated map, then returns to current conditions", async ({page}) => {
  await page.goto("");
  const history = page.getByRole("button", {name:"History",exact:true});
  test.skip(!await page.locator("#timeline").getAttribute("data-history"), "No historical maps in this snapshot");
  const map = page.locator("svg.map");
  const current = await map.locator("a").evaluateAll(nodes => nodes.map(n => n.getAttribute("aria-label")));
  await history.click();
  const slider = page.getByRole("slider", {name:"Weekly drought map"});
  await slider.press("Home");
  await expect(page).toHaveURL(/week=\d{4}-\d{2}-\d{2}/);
  await page.reload();
  await expect(slider).toHaveValue("0");
  await page.getByRole("button", {name:"Play",exact:true}).click();
  await expect(slider).not.toHaveValue("0");
  const select = page.getByLabel("Map layer");
  if (await select.locator("option").count() > 1) {
    await select.selectOption({ index: 1 });
    await expect(page.locator("#replay")).toHaveAttribute("aria-expanded", "false");
    await expect(slider).toBeHidden();
    await expect(page).not.toHaveURL(/week=/);
    await select.selectOption("drought");
    await expect(history).toHaveAttribute("aria-expanded", "false");
    await history.click();
    await expect(slider).toBeVisible();
  }
  await history.click();
  await expect(slider).toBeHidden();
  expect(await map.locator("a").evaluateAll(nodes => nodes.map(n => n.getAttribute("aria-label")))).toEqual(current);
});

test("soil station map and depth readings stay in sync", async ({ page }) => {
  const { texas, counties } = loadLatest();
  const sites = texas.soil ?? [];
  await page.goto("");
  const picker = page.locator("#soil-station");
  await expect(picker.locator("option")).toHaveCount(sites.length);
  if (!sites.length) return;
  const dots = page.locator(".soil circle[data-index]");
  await expect(dots).toHaveCount(sites.length);
  await picker.selectOption({ index: sites.length - 1 });
  await expect(page.locator(".soil .ring")).toHaveAttribute("cx", (await dots.last().getAttribute("cx"))!);
  await dots.first().dispatchEvent("click");
  await expect(picker).toHaveJSProperty("selectedIndex", 0);
  const label = await picker.locator("option").first().textContent();
  const first = sites.find(s => label === counties[s.fips].name + " County · " + s.name)!;
  const reading = first.profile.find(r => r.cm === 10)?.moisture;
  await expect(page.locator(".soil tbody tr").nth(1).locator("td").first())
    .toHaveText(reading == null ? "—" : reading.toFixed(1) + "%");
  expect(await page.locator(".soil").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const slug = counties[first.fips].district;
  await page.goto("district/" + slug + "/");
  await expect(picker.locator("option")).toHaveCount(sites.filter(s => counties[s.fips].district === slug).length);
  await expect(page.locator(".soil tbody tr")).toHaveCount(4);
});

test("map history changes speed without moving the scrubber or starting paused playback", async ({ page }) => {
  const id = loadLatest().map_history?.[0];
  test.skip(!id, "No additional archives in this snapshot");
  await page.clock.install({ time: new Date("2026-06-01T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-06-01T12:00:01Z"));
  await page.goto(`?layer=${id}`);
  await page.locator("#replay").click();
  const speed = page.getByLabel("Playback speed");
  const slider = page.locator("#map-date");
  await expect(slider).toBeVisible();
  await expect(speed).toHaveValue("1");
  await slider.press("Home");
  await speed.selectOption("0.5");
  await page.clock.runFor(1600);
  await expect(slider).toHaveValue("0");
  await page.locator("#play").click();
  await page.clock.runFor(1000);
  await expect(slider).toHaveValue("0");
  await speed.selectOption("2");
  await page.clock.runFor(399);
  await expect(slider).toHaveValue("0");
  await page.clock.runFor(1);
  await expect(slider).toHaveValue("1");
  await page.getByLabel("Map layer").selectOption("drought");
  await expect(speed).toBeHidden();
  await page.getByLabel("Map layer").selectOption(id!);
  await page.locator("#replay").click();
  await expect(speed).toHaveValue("2");
  await expect(page.locator("#play")).toHaveText("Play");
});
