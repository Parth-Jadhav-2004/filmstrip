// Run against a local production build and a development Clerk instance.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import {
  base,
  call,
  cleanup,
  enter,
  preferences,
  profile,
  testAccount,
} from "./session.mjs";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const setup = await browser.newPage();
  await enter(setup, await testAccount(setup), true);
  await setup.context().unrouteAll({ behavior: "wait" });
  const draft = (id, name) => ({
    action: "push",
    draft: true,
    id,
    item: { id, name, project: { films: [{}, {}, {}, {}], style: {} } },
  });
  for (const data of [
    profile,
    { action: "letterboxd", letterboxd: "" },
    preferences,
    { action: "preview" },
    draft("reopen", "Cloud draft"),
  ])
    await call(setup, data);
  const visits = [];
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      isMobile: mobile,
      hasTouch: mobile,
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
    });
    await context.addCookies(await setup.context().cookies());
    // Warm the browser cache once, then open the site in five fresh tabs.
    for (const path of ["/dashboard", "/", "/", "/", "/", "/"]) {
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: mobile ? 150 : 80,
        downloadThroughput: mobile ? 625000 : 2500000,
        uploadThroughput: 500000,
      });
      if (mobile) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      let lists = 0;
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (
          r.url() === base + "/api/library" &&
          r.postDataJSON()?.action === "list"
        )
          lists++;
      });
      await page.addInitScript(() => {
        // ClientShell sets the viewport variable in its first mount effect.
        const mounted = () => {
          if (
            document.documentElement?.style.getPropertyValue("--visible-height")
          )
            performance.mark("mounted");
          else requestAnimationFrame(mounted);
        };
        requestAnimationFrame(mounted);
        const watch = () => {
          const draft = document.querySelector(".work span");
          if (
            draft?.textContent === "Cloud draft" &&
            draft.getClientRects().length
          )
            performance.mark("draft");
          else requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
      });
      const response = await page.goto(base + path, { waitUntil: "commit" });
      await page.waitForFunction(
        () => performance.getEntriesByName("draft").length > 0,
      );
      await page.getByText("Welcome, Studio Test").waitFor();
      await page.waitForURL("**/dashboard", { waitUntil: "commit" });
      await page.waitForFunction(
        () => performance.getEntriesByName("mounted").length > 0,
      );
      await page.getByRole("link", { name: "Library", exact: true }).click();
      await page.getByRole("heading", { name: "Your library" }).waitFor();
      assert.equal(
        await page.evaluate(() => performance.getEntriesByName("draft").length),
        1,
        "Navigation must stay in the workspace",
      );
      const metrics = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        return {
          redirects: nav.redirectCount,
          firstByte: Math.round(nav.responseStart),
          paint: performance.getEntriesByName("first-contentful-paint")[0]
            ?.startTime,
          mounted: Math.round(
            performance.getEntriesByName("mounted")[0].startTime,
          ),
          draft: Math.round(performance.getEntriesByName("draft")[0].startTime),
        };
      });
      visits.push({ mobile, path, ...metrics, lists });
      assert.match(response.headers()["cache-control"], /no-store/);
      assert.deepEqual(errors, []);
      await page.close();
    }
    await context.close();
  }
  console.table(visits);
  for (const visit of visits) {
    assert.equal(
      visit.redirects,
      0,
      "Opening Home should take one document request",
    );
    assert.equal(
      visit.lists,
      0,
      "Initial draft metadata should arrive with the page",
    );
  }

  // An abbreviated dashboard snapshot must never truncate the full library.
  for (let i = 1; i <= 6; i++) await call(setup, draft("new-" + i, "New " + i));
  await setup.goto(base + "/");
  await setup.waitForURL("**/dashboard");
  await setup.locator(".work").nth(5).waitFor();
  assert.equal(await setup.locator(".work").count(), 6);
  await setup.getByRole("link", { name: "Library", exact: true }).click();
  await setup
    .locator(".work")
    .getByText("Cloud draft", { exact: true })
    .waitFor();
  assert.equal(await setup.locator(".work").count(), 7);
} finally {
  await browser.close();
  await cleanup();
}
