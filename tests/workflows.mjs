import { chromium } from "playwright-core";
import { cleanup, editor } from "./session.mjs";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage({ viewport: { width: 915, height: 588 } });
  page.setDefaultTimeout(8000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  let feeds = 0,
    details = 0;
  const movies = Array.from({ length: 4 }, (_, i) => ({
    title: "Watch " + i,
    year: "2025",
    date: "2025-12-0" + (4 - i),
    id: String(i + 1),
    type: "movie",
    poster: "/film/p0.jpg",
    posters: ["/film/p0.jpg"],
    still: "/film/b0.jpg",
    stills: ["/film/b0.jpg"],
    logos: [],
    rating: 4,
    user: "fixture",
    review: "",
    director: "Test",
    runtime: "123",
  }));
  await page.route("**/api/monthly?*", (r) =>
    r.fulfill({ json: { source: "feed", month: "2025-12", films: movies } }),
  );
  // Hold the first read across close/reopen, then reopen once more while fresh.
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/api/diary?*", async (r) => {
    feeds++;
    await gate;
    await r.fulfill({ json: movies });
  });
  await page.route("**/api/catalog?*", (r) => {
    details++;
    return r.fulfill({
      json: movies[
        Number(new URL(r.request().url()).searchParams.get("id")) - 1
      ],
    });
  });
  await editor(page, "fixture");
  if (process.env.PRODUCTION_URL)
    await page.goto(process.env.PRODUCTION_URL + "/editor");
  const format = async (name) => {
    await page.getByRole("combobox", { name: "Canvas format" }).click();
    await page.getByRole("option", { name: new RegExp("^" + name) }).click();
  };
  async function preview() {
    await click("Preview");
    const img = page.locator("img.large");
    await img.evaluate((el) => el.decode());
    const fits = await img.evaluate((el) => {
      const body = el.closest(".dialog-body"),
        bounds = body.getBoundingClientRect(),
        rect = el.getBoundingClientRect();
      return (
        rect.width > 100 &&
        rect.left >= bounds.left &&
        rect.right <= bounds.right + 1 &&
        rect.top >= bounds.top &&
        rect.bottom <= bounds.bottom + 1 &&
        body.scrollWidth <= body.clientWidth + 1 &&
        Math.abs(rect.width - rect.height) < 1
      );
    });
    await click("Close");
    return fits;
  }
  await page.locator("canvas").first().waitFor();
  await format("Square");
  let square = await preview();
  for (const [width, height] of [
    [915, 820],
    [375, 667],
    [667, 375],
  ]) {
    await page.setViewportSize({ width, height });
    square = (await preview()) && square;
  }
  await page.setViewportSize({ width: 915, height: 588 });
  await format("Wide");
  await click("Text");
  const label = page.getByLabel("Top label");
  await label.fill("TEST");
  await click("Style");
  await click("Space Mono");
  await click("Style presets");
  await page.getByPlaceholder("Preset name").fill("My style");
  await click("Save current style");
  await click("Close");
  await click("Reset style");
  assert.equal(
    await button("Space Mono").getAttribute("aria-pressed"),
    "false",
  );
  await click("Undo");
  assert.equal(await button("Space Mono").getAttribute("aria-pressed"), "true");
  await click("Redo");
  await click("Text");
  const reset =
    (await label.inputValue()) === "TEST" &&
    (
      await page.getByRole("combobox", { name: "Canvas format" }).innerText()
    ).includes("Wide");
  await format("Portrait");
  await label.fill("TEST AGAIN");
  await click("Style");
  await click("Style presets");
  await click("My style");
  const font =
    (await button("Space Mono").getAttribute("aria-pressed")) === "true";
  await click("Text");
  const preset =
    font &&
    (await label.inputValue()) === "TEST AGAIN" &&
    (
      await page.getByRole("combobox", { name: "Canvas format" }).innerText()
    ).includes("Portrait");
  await page.locator(".studio[data-collapsed=false]").waitFor();
  await click("Film");
  await click("Replace with latest film");
  await click("Cancel");
  await click("Browse diary");
  await page.getByText("Loading diary…").waitFor();
  await click("Close");
  await click("Browse diary");
  await page.getByText("Loading diary…").waitFor();
  release();
  await page.locator(".results b").first().waitFor();
  assert.equal(details, 0, "Canceled latest film must not load catalog details");
  await click("Close");
  await click("Browse diary");
  await click("Use latest four");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(details, 0, "A four-film grid can use existing diary posters");
  await page
    .getByRole("button", { name: /Latest film/i })
    .first()
    .click();
  await page.locator(".slots").waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Watch 0" }).waitFor();
  await click("Undo");
  await page.locator(".slots").waitFor();
  console.log({ square, reset, preset, feeds, details });
  assert.deepEqual(
    { square, reset, preset, feeds, details },
    { square: true, reset: true, preset: true, feeds: 1, details: 1 },
  );
  await page.clock.setFixedTime(new Date(Date.now() + 60_000));
  await click("Browse diary");
  await page.locator(".results b").first().waitFor();
  assert.equal(feeds, 2);
  await click("Refresh diary");
  await page.locator(".results b").first().waitFor();
  assert.equal(feeds, 3);
  console.log("Expiry and explicit refresh passed");
} finally {
  await browser.close();
  await cleanup();
}
