import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { base, call, testAccount, enter, cleanup } from "./session.mjs";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  await enter(page, await testAccount(page), true);
  await page.context().unrouteAll({ behavior: "wait" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const link = (name) => page.getByRole("link", { name, exact: true });
  const order = [];
  const documents = [];
  const hold = Promise.withResolvers();
  page.on("request", (request) => {
    if (request.resourceType() === "document" && request.url().startsWith(base))
      documents.push(request.url());
  });
  await page.route(base + "/api/library", async (route) => {
    const { action, owner } = route.request().postDataJSON();
    assert(owner);
    order.push(action);
    if (order.length === 1) await hold.promise;
    if (order.length <= 2)
      return route.fulfill({
        status: 503,
        json: { error: "Storage unavailable" },
      });
    await route.continue();
  });
  await page.getByLabel("Display name").fill("Queued User");
  await button("Continue").click();
  await button("Continue with manual film search").click();
  await page.getByRole("button", { name: /Editorial/ }).click();
  await button("Continue").click();
  await button("Open dashboard").waitFor();
  assert.deepEqual(order, ["profile"]);
  hold.resolve();
  await button("Retry save").waitFor();
  assert(await button("Open dashboard").isDisabled());
  await button("Retry save").click();
  await page.getByText("Saving progress…").waitFor({ state: "hidden" });
  await button("Open dashboard").click();
  await page.getByText("Welcome, Queued User").waitFor();
  assert.deepEqual(order.slice(0, 6), [
    "profile",
    "profile",
    "profile",
    "letterboxd",
    "preferences",
    "preview",
  ]);
  assert.equal((await call(page, { action: "list" })).name, "Queued User");
  await link("Create").click();
  await link("Library").click();
  await page.goBack();
  await page.getByRole("heading", { name: "Create", exact: true }).waitFor();
  await page.goForward();
  await page.getByRole("heading", { name: "Your library" }).waitFor();
  await link("Home").click();
  await button("Edit sample poster").click();
  await button("Text").click();
  await page
    .getByRole("textbox", { name: "Title", exact: true })
    .fill("Quick exit");
  await link("Filmstrip dashboard").click();
  await page
    .locator(".work")
    .getByText("Quick exit", { exact: true })
    .waitFor();
  assert.deepEqual(documents, []);
  await page.reload();
  await page
    .locator(".work")
    .getByText("Quick exit", { exact: true })
    .waitFor();
  console.log(
    "Queued onboarding, recovery, browser history and immediate editor exit passed",
  );
  await page.goto(base + "/signup");
  await page.waitForURL("**/dashboard");
  const film = {
    id: "123",
    title: "Diary sample",
    year: "2025",
    date: "2025-11-30",
    type: "movie",
    poster: "/film/p2.jpg",
    posters: ["/film/p2.jpg"],
    still: "",
    stills: [],
    logos: [],
    director: "",
    runtime: "",
    rating: 4,
  };
  await call(page, { action: "letterboxd", letterboxd: "fixture" });
  let feedReads = 0;
  await page.route("**/api/diary?*", (r) => {
    feedReads++;
    return r.fulfill({
      json: [film],
      headers: { "Cache-Control": "no-store" },
    });
  });
  await page.route("**/api/monthly?*", (r) =>
    r.fulfill({ json: { source: "api", month: "2025-11", films: [film] } }),
  );
  const metadata = Promise.withResolvers();
  let loads = 0;
  await page.route("**/api/catalog?*", async (r) => {
    loads++;
    await metadata.promise;
    await r.fulfill({
      json: { ...film, director: "Fixture director", runtime: "92" },
    });
  });
  await page.reload();
  await page.getByText(/Latest .*Diary sample/).click();
  assert.equal(
    feedReads,
    1,
    "Hydration should reuse the dashboard feed preload",
  );
  await button("Text").click();
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("My custom title");
  const director = page.getByLabel("Director or creator");
  await director.fill("My custom credit");
  metadata.resolve();
  await page.waitForFunction(
    () => document.querySelector('input[type="number"]')?.value === "92",
  );
  assert.equal(await title.inputValue(), "My custom title");
  assert.equal(await director.inputValue(), "My custom credit");
  assert.equal(loads, 1);
  console.log(
    "Signed-in redirect and live editing while diary details load passed",
  );
} finally {
  await browser.close();
  await cleanup();
}
