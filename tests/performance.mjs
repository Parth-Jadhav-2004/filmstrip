// Run against a local production build with a development Clerk instance.
import { chromium } from "playwright-core";
import {
  base,
  enter,
  testAccount,
  cleanup,
  call,
  profile,
  preferences,
} from "./session.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
const sample = {
  title: "Fixture",
  year: "2025",
  type: "movie",
  date: "2025-11-12",
  id: "123",
  poster: "/film/p3.jpg",
  posters: ["/film/p3.jpg"],
  still: "",
  stills: [],
  logo: "",
  logos: [],
  director: "",
  runtime: "",
  rating: 4,
  user: "sample",
  review: "Rating test",
};
const runs = [];
try {
  for (let trial = 0; trial < 3; trial++) {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const timings = {};
    const account = await testAccount(page);
    await page.goto(base);
    await page.waitForFunction(() => window.Clerk?.loaded);
    timings.landingJs = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter(
          (e) =>
            e.name.startsWith(location.origin + "/_next/") &&
            e.name.endsWith(".js"),
        )
        .reduce((a, e) => a + e.decodedBodySize, 0),
    );
    await enter(page, account, true);
    await page.context().unrouteAll({ behavior: "wait" });
    for (const s of [
      profile,
      { action: "letterboxd", letterboxd: "fixture" },
      preferences,
      { action: "preview" },
    ])
      await call(page, s);
    let queries = 0;
    await page.route("**/api/diary?*", (r) => r.fulfill({ json: [sample] }));
    await page.route("**/api/monthly?*", async (r) => {
      await sleep(400);
      await r.fulfill({
        json: { films: [sample], source: "api", month: "2025-11" },
      });
    });
    await page.route("**/api/catalog?*", async (r) => {
      const byId = new URL(r.request().url()).searchParams.has("id");
      if (!byId) queries++;
      await sleep(400);
      await r.fulfill({
        json: byId
          ? {
              ...sample,
              director: "Director example",
              still: "/film/b0.jpg",
              stills: ["/film/b0.jpg"],
            }
          : [sample],
      });
    });
    await page.route(base + "/api/library", async (r) => {
      await sleep(400);
      await r.continue();
    });
    const tileWait = async (n) =>
      page.waitForFunction((n) => {
        const images = [
          ...document.querySelectorAll(".shelf:last-child .tile img"),
        ];
        return (
          images.length === n &&
          images.every((im) => im.complete && im.naturalWidth > 0)
        );
      }, n);
    await page.goto(base + "/templates", { waitUntil: "commit" });
    await tileWait(13);
    timings.templates = await page.evaluate(() =>
      Math.round(
        performance.now() -
          performance.getEntriesByType("navigation")[0].responseStart,
      ),
    );
    await page.waitForFunction(() => window.Clerk?.loaded);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const link = (name) => page.getByRole("link", { name, exact: true });
    const now = () => page.evaluate(() => performance.now());
    await link("Library").click();
    await page.getByText("Your library", { exact: true }).waitFor();
    await sleep(500);
    let t = await now();
    await link("Home").click();
    await tileWait(6);
    timings.sixPreviews = Math.round((await now()) - t);
    await page.getByText(/Latest .*Fixture/).waitFor();
    async function search(key) {
      await page.locator(".homeTitle button").click();
      const field = page.getByLabel("Film or series title");
      await field.waitFor();
      const t = await now();
      const pending =
        key === "search" && page.waitForRequest("**/api/catalog?q=Fixture");
      await field.fill("Fixture");
      if (pending) {
        // Equivalent edits and Enter must not restart the active search.
        await pending;
        await field.press("Enter");
        await field.fill("fixture ");
        assert.equal(await field.inputValue(), "fixture ");
      }
      await page.waitForFunction(() =>
        document
          .querySelector('[role="dialog"]')
          ?.innerText.includes("Fixture"),
      );
      timings[key] = Math.round((await now()) - t);
      await button("Close").click();
    }
    await search("search");
    assert.equal(queries, 1, "Equivalent edits must reuse the active search");
    await search("repeatSearch");
    timings.queries = queries;
    assert.equal(queries, 1, "Reopening search must reuse the exact title");
    t = await now();
    await page.getByText(/Latest .*Fixture/).click();
    await page.waitForFunction(
      () =>
        document.querySelector(".topbar") && document.querySelector("canvas"),
    );
    timings.diaryEditor = Math.round((await now()) - t);
    await page.waitForFunction(() =>
      document.querySelector(".saved")?.textContent.includes("Saved to cloud"),
    );
    timings.diarySaved = Math.round((await now()) - t);
    await button("Text").click();
    assert.equal(
      await page
        .getByRole("textbox", { name: "Director or creator", exact: true })
        .inputValue(),
      "Director example",
    );
    await link("Filmstrip dashboard").click();
    await tileWait(6);
    t = await now();
    await button("Edit sample poster").click();
    await page.waitForFunction(() =>
      document.querySelector(".saved")?.textContent.includes("Saved to cloud"),
    );
    timings.sampleSaved = Math.round((await now()) - t);
    console.log(JSON.stringify(timings));
    runs.push(timings);
    await page.close();
  }
  console.log(
    "Medians",
    Object.fromEntries(
      Object.keys(runs[0]).map((k) => [
        k,
        runs.map((r) => r[k]).sort((a, b) => a - b)[1],
      ]),
    ),
  );
} finally {
  await browser.close();
  await cleanup();
}
