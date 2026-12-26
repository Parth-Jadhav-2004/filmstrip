import { cleanup, editor, call } from "./session.mjs";
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 667 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const film = (month, i) => ({
    id: String(i + 1),
    type: "movie",
    title: "Film" + i,
    year: "2025",
    date: month + "-" + String((i % 28) + 1).padStart(2, "0"),
    poster: "/film/p" + (i % 6) + ".jpg",
    posters: [],
    rating: 3 + (i % 3),
    link: month + "/" + i,
  });
  let username = "",
    mode = "feed";
  const queries = [];

  await page.route("**/api/catalog?*", (r) => {
    const q = new URL(r.request().url()).searchParams;
    if (!q.get("id")) return r.fulfill({ json: [] });
    return r.fulfill({
      json: {
        ...film("2025-01", Number(q.get("id")) - 1),
        posters: ["/film/p5.jpg", "/film/p4.jpg"],
      },
    });
  });
  const sizes = {
    "2025-01": 10,
    "2025-02": 15,
    "2025-03": 20,
    "2025-04": 31,
    "2025-05": 35,
    "2025-06": 42,
  };
  const suggestion = Promise.withResolvers();
  await page.route("**/api/monthly?*", async (r) => {
    const q = new URL(r.request().url()).searchParams;
    const month = q.get("month") || "2025-06";
    queries.push([q.get("user"), q.get("month")]);
    if (mode === "offline")
      return r.fulfill({ status: 502, json: { error: "offline" } });
    if (mode === "feed") {
      const watch = film("2025-09", 1);
      return r.fulfill({
        json: {
          source: "feed",
          month: q.get("month"),
          films: [watch, { ...watch, link: "rewatch" }],
        },
      });
    }
    await suggestion.promise;
    const films =
      month === "2024-12"
        ? [{ ...film(month, 0), title: "Missing", poster: "", id: "" }]
        : Array.from({ length: sizes[month] || 0 }, (_, i) => film(month, i));
    return r.fulfill({ json: { source: "api", month, films } });
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const download = async (name) => {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      click(name),
    ]);
    return readFile(await file.path());
  };
  await editor(page);
  await click("Film");
  await click("Diary");
  await click("Monthly Story");
  const dialog = page.getByRole("dialog");
  const preview = dialog.getByRole("img", { name: "Monthly Story preview" });
  await dialog.getByLabel("Letterboxd username").fill("sample");
  await click("Load diary");
  await preview.waitFor();

  await dialog.getByText(/Some watches may be missing/).waitFor();
  assert.equal(await dialog.locator("input[type=file]").count(), 0);
  assert.equal(await dialog.locator(".storyHit").count(), 2);
  await click("Refresh");
  await preview.waitFor();
  assert.equal(await dialog.locator(".storyHit").count(), 2);
  mode = "offline";
  await click("Refresh");
  await dialog.getByText(/Showing saved entries/).waitFor();
  await click("Change username");
  await dialog.getByLabel("Letterboxd username").fill("another");
  await click("Load diary");
  await dialog.getByText("offline").waitFor();
  await click("Close");
  username = "sample";
  await call(page, { action: "letterboxd", letterboxd: username });
  mode = "api";
  const before = queries.length;
  const started = page.waitForRequest("**/api/monthly?*");
  await page.reload();
  await click("Film");
  await click("Diary");
  await started;
  await click("Monthly Story");
  await dialog.getByText("Loading diary…").waitFor();
  suggestion.resolve();
  await preview.waitFor();
  assert.equal(queries.length, before + 1);
  await click("Close");
  await page.getByText("Suggested story").waitFor();
  assert.deepEqual(queries.at(-1), ["sample", ""]);
  const count = queries.length;
  await click("Monthly Story");
  await preview.waitFor();
  assert.equal(queries.length, count);
  await dialog.getByText("1 / 3").waitFor();
  await click("Change poster");
  const zoom = dialog.getByRole("slider", { name: "Poster zoom" });
  await zoom.scrollIntoViewIfNeeded();
  const art = await preview.boundingBox();
  assert(
    art.height > 150 &&
      art.y >= 0 &&
      art.y + art.height <= (await zoom.boundingBox()).y,
  );
  await click("Done editing artwork");
  await click("Next month");
  await dialog.getByText(/No watches available/).waitFor();
  await click("Previous month");
  await preview.waitFor();
  async function choose(month, expected) {
    await dialog.getByRole("combobox", { name: "Month" }).click();
    await page.getByRole("option", { name: month }).click();
    await dialog.getByText(expected, { exact: false }).waitFor();
    await preview.waitFor();
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  }
  await choose("January 2025", "Spotlight · 10");
  const original = await download("Download PNG");
  const monthFormats = await page.evaluateHandle(() => {
    const format = Date.prototype.toLocaleDateString;
    let calls = 0;
    Date.prototype.toLocaleDateString = function (locale, options) {
      if (options?.month === "long" && options.year === "numeric") calls++;
      return format.call(this, locale, options);
    };
    return () => {
      Date.prototype.toLocaleDateString = format;
      return calls;
    };
  });
  await dialog.getByLabel("Username", { exact: true }).fill("new_username");
  const png = await download("Download PNG");
  assert(!original.equals(png));
  assert.equal(await monthFormats.evaluate((stop) => stop()), 0);
  assert.equal(png.readUInt32BE(16), 1080);
  assert.equal(png.readUInt32BE(20), 1920);
  assert.deepEqual(queries.at(-1), ["sample", "2025-01"]);
  async function color(label, value) {
    const input = dialog.getByLabel(label, { exact: true });
    await input.fill(value);
    await dialog.getByText("Monthly Story", { exact: true }).click();
    await page.waitForTimeout(300);
  }
  await color("Background", "#44132c");
  const recolored = await download("Download PNG");
  assert(!png.equals(recolored));
  await color("Accent", "#ffa733");
  const themed = await download("Download PNG");
  assert(!themed.equals(recolored));
  const hits = dialog.locator(".storyHit");
  assert.equal(await hits.count(), 10);
  await hits.first().click();
  await click("Poster option 2");
  await dialog.getByText("Restore original").waitFor();
  const replaced = await download("Download PNG");
  assert(!themed.equals(replaced));
  await click("Crop detail");
  const detail = dialog.getByRole("img", { name: "Selected poster crop" });
  const crop = dialog.locator(".cropDetail");
  await detail.waitFor();
  for (const name of [
    "Poster zoom",
    "Horizontal position",
    "Vertical position",
  ]) {
    const slider = dialog.getByRole("slider", { name });
    await slider.scrollIntoViewIfNeeded();
    const box = await crop.boundingBox(),
      control = await slider.boundingBox();
    assert(
      box.height > 150 &&
        box.y >= 0 &&
        box.y + box.height <= control.y &&
        control.y + control.height < 667,
    );
    const previous = await detail.getAttribute("src");
    await slider.press("End");
    await page.waitForFunction(
      (old) => document.querySelector(".cropDetail img")?.src !== old,
      previous,
    );
    await detail.evaluate((img) => img.decode());
    if (process.env.TEST_SCREENS)
      await page.screenshot({ path: ".next/crop.png" });
  }
  await click("Story");
  await preview.waitFor();
  assert((await preview.boundingBox()).height > 150);
  if (process.env.TEST_SCREENS)
    await page.screenshot({ path: ".next/story.png" });
  const zoomed = await download("Download PNG");
  assert(!zoomed.equals(replaced));
  await hits.nth(1).click();
  assert.equal(await dialog.getByText("Restore original").count(), 0);
  await click("Done editing artwork");
  await choose("February 2025", "Grid · 15");
  await choose("January 2025", "Spotlight · 10");
  assert(zoomed.equals(await download("Download PNG")));
  await choose("February 2025", "Grid · 15");
  await choose("March 2025", "Grid · 20");
  await choose("April 2025", "Grid · 16");
  await click("Next slide");
  await dialog.getByText(/Grid · 15/).waitFor();
  await choose("May 2025", "Grid · 18");
  const files = unzipSync(await download("Download all slides as ZIP"));
  assert.deepEqual(Object.keys(files), [
    "diary-2025-05-01.png",
    "diary-2025-05-02.png",
  ]);
  assert.notDeepEqual(...Object.values(files));
  await click("Calendar");
  await dialog.getByText(/extra watches/).waitFor();
  await preview.waitFor();
  assert.equal(await dialog.getByText("Download all slides as ZIP").count(), 0);
  await choose("January 2025", "extra watches");
  await click("Previous month");
  await dialog.getByText(/Title cards for missing artwork/).waitFor();
  await click("Grid");
  const missing = await download("Download PNG");
  await click("Change poster");
  await dialog.locator("input[type=file]").setInputFiles("public/film/p1.jpg");
  await dialog.getByText("Restore original").waitFor();
  await dialog
    .getByText(/Title cards for missing artwork/)
    .waitFor({ state: "hidden" });
  const fixed = await download("Download PNG");
  assert.notDeepEqual(missing, fixed);
  await click("Restore original");
  await dialog.getByText(/Title cards for missing artwork/).waitFor();
  await click("Close");
  assert.deepEqual(errors, []);
  console.log(
    "Monthly suggestions, username sync, offline diary, poster edits, colors, calendar and PNG/ZIP passed",
  );
} finally {
  await browser.close();
  await cleanup();
}
