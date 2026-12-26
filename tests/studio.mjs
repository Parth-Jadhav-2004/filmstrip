import { cleanup, enter, editor, call } from "./session.mjs";
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { randomUUID } from "node:crypto";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  async function download(name) {
    const [d] = await Promise.all([page.waitForEvent("download"), click(name)]);
    return readFile(await d.path());
  }
  const url = process.env.BASE_URL || "http://127.0.0.1:3077";
  const cred = await editor(page);
  const canvas = page.locator("canvas").first();
  await canvas.waitFor();
  await page
    .getByText("Loading artwork…", { exact: true })
    .waitFor({ state: "hidden" });
  await click("Layers");
  await page.waitForTimeout(250);
  const r = await canvas.boundingBox();
  await page.mouse.move(r.x + r.width * 0.936, r.y + r.height * 0.765);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.84, r.y + r.height * 0.754, {
    steps: 8,
  });
  await page.mouse.up();
  assert.ok(parseInt(await page.locator("output").first().innerText()) < 100);
  await click("Reset layer");
  const handles = page.locator(".paper canvas").nth(1);
  const title = page.locator(".layerList").getByText("Title", { exact: true });
  await page.mouse.click(r.x + 5, r.y + 5);
  await handles.waitFor({ state: "detached" });
  assert.equal(await title.getAttribute("aria-pressed"), "false");
  await title.click();
  await handles.waitFor();
  await page.keyboard.press("Escape");
  await handles.waitFor({ state: "detached" });
  await title.click();
  await handles.waitFor();
  await page.locator(".canvasBox").click({ position: { x: 3, y: 3 } });
  await handles.waitFor({ state: "detached" });
  await title.click();
  await handles.waitFor();
  await title.click();
  await handles.waitFor({ state: "detached" });
  await title.click();
  await handles.waitFor();
  await page.setViewportSize({ width: 860, height: 960 });
  await page.locator(".styleStrip").waitFor();
  await handles.waitFor({ state: "detached" });
  for (const width of [861, 981, 1024, 1050, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await button("Projects").waitFor();
    await page.waitForFunction(() => {
      const paper = document.querySelector(".paper").getBoundingClientRect();
      const box = document.querySelector(".canvasBox").getBoundingClientRect();
      return (
        paper.width > 0 &&
        paper.left >= box.left &&
        paper.right <= box.right &&
        paper.bottom <= box.bottom
      );
    });
    assert.equal(await handles.count(), 0);
    assert(
      await page
        .locator(".topbar")
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.querySelector(".brand").scrollWidth <=
              el.querySelector(".brand").clientWidth &&
            getComputedStyle(el.querySelector(".primary")).backgroundColor ===
              "rgb(255, 255, 255)",
        ),
      "Desktop toolbar at " + width,
    );
  }
  await click("Layout");
  const templates = page.locator(".layouts").last().getByRole("button");
  assert.equal(await templates.count(), 13);
  for (const item of await templates.all()) await item.click();
  await click("Projects");
  await click("Save copy");
  await page.getByLabel("Project name").fill("Second");
  await click("Save copy");
  await page.getByRole("checkbox", { name: "Select Second" }).check();
  await page.getByRole("checkbox").nth(1).check();
  const zip = await download("Export selected PNGs as ZIP (2)");
  assert.equal(Object.keys(unzipSync(zip)).length, 2);
  console.log("Layer handles, templates and batch PNG export passed");
  if (process.env.TEST_LOCAL_ACCOUNTS === "1") {
    const dialog = page.getByRole("dialog");
    await page.route("**/api/monthly?*", (r) =>
      r.fulfill({ json: { source: "feed", month: "", films: [] } }),
    );
    await call(page, { action: "letterboxd", letterboxd: "movie_test" });
    await click("Account");
    await button("Download copy").waitFor();
    const other = await browser.newPage();
    await other.goto(url);
    const anon = await other.request.get(url + "/api/library");
    assert.equal(anon.status(), 401);
    await editor(other);
    const second = await (await other.request.get(url + "/api/library")).json();
    assert.deepEqual(second.projects, []);
    assert.equal(second.letterboxd, "");
    const first = await (await page.request.get(url + "/api/library")).json();
    await call(other, { action: "pull", id: first.projects[0].id }, 404);
    await other.close();
    const draft = page.url();
    await page.goto(url + "/settings");
    await click("Sign out");
    await page.waitForURL("**/login");
    await enter(page, cred);
    await page.goto(draft);
    await click("Projects");
    await click("Account");
    await click("Download copy");
    await dialog.getByText("Saved on this device").waitFor();
    for (let i = 0; i < 2; i++) {
      await click("Delete");
      await click("Confirm");
    }
    await dialog.getByText("No synced projects yet.").waitFor();
    await click("Close");
    await page.reload();
    await button("Replace with latest film").waitFor();
    const entry = {
      id: "105",
      title: "Newest",
      date: "2026-10-15",
      year: "2026",
      user: "movie_test",
      review: "An editable review",
      poster: "/film/p2.jpg",
      posters: ["/film/p2.jpg"],
      still: "",
      stills: [],
      logo: "",
      logos: [],
      type: "movie",
      rating: 4.5,
      runtime: "100",
      director: "Director",
      rewatch: true,
    };
    await page.route("**/api/diary?user=movie_test", (route) =>
      route.fulfill({
        json: [
          { ...entry, title: "Earlier", date: "2026-10-01" },
          entry,
          { ...entry, date: "", title: "Undated" },
        ],
      }),
    );
    const catalogRequests = [];
    await page.route("**/api/catalog?*", (route) => {
      const params = new URL(route.request().url()).searchParams;
      catalogRequests.push(params.get("id"));
      return route.fulfill({
        json:
          params.get("id") === "105"
            ? {
                ...entry,
                review: "",
                rating: 0,
                still: "/film/b4.jpg",
                stills: ["/film/b4.jpg"],
              }
            : [],
      });
    });
    assert.equal(await button("Import from Letterboxd").count(), 0);
    await click("Browse diary");
    await dialog.getByText("Newest").waitFor();
    assert.deepEqual(await dialog.locator(".results b").allTextContents(), [
      "Newest",
      "Earlier",
    ]);
    await click("Close");
    await click("Replace with latest film");
    await page.getByRole("heading", { name: "Newest" }).waitFor();
    assert.deepEqual(catalogRequests, ["105"]);
    await click("Text");
    assert.equal(await page.locator("textarea").inputValue(), entry.review);
    await page.locator("textarea").fill("Edited after import");
    await click("Film");
    await page.route("**/api/diary?user=movie_test", (route) =>
      route.fulfill({ json: [] }),
    );
    await click("Browse diary");
    await click("Refresh diary");
    await dialog.getByText("No recent diary entries found.").waitFor();
    await click("Close");
    await click("Replace with latest film");
    await page.getByText("No recent diary entries found.").waitFor();
    await click("Text");
    assert.equal(
      await page.locator("textarea").inputValue(),
      "Edited after import",
    );
    await click("Film");
    await click("Projects");
    await click("Account");
    await call(page, { action: "letterboxd", letterboxd: "" });
    assert.equal(
      (await (await page.request.get(url + "/api/library")).json()).letterboxd,
      "",
    );
    await click("Device");
    assert.equal(await dialog.getByRole("checkbox").count(), 3);
    console.log(
      "Account isolation, upload, logout, sign-in, download and removal passed",
    );
  }
  await click("Close");
  await click("Export");
  await click("4K");
  const png = await download("Download PNG");
  assert.equal(png.readUInt32BE(20), 4096);
  await click("Export");
  await click("Motion");
  const video = await download("Download WebM");
  assert.equal(video.readUInt32BE(0), 0x1a45dfa3);
  assert.ok(video.length > 10000);
  console.log("4K and WebM exports passed");
  await click("Project options");
  assert.equal(
    await page.getByRole("combobox", { name: "Language" }).count(),
    0,
  );
  await click("Close");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await click("Layers");
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("English interface and mobile layout passed");
} finally {
  await browser.close();
  await cleanup();
}
