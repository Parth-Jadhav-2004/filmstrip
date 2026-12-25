import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { cleanup, editor, base } from "./session.mjs";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 375, height: 667 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().tap();
  const shot = async (label) => {
    if (process.env.TEST_SCREENS)
      await page.screenshot({ path: ".next/" + label + ".png" });
  };
  await editor(page);
  const paper = page.locator(".paper");
  const panel = page.locator("aside .panel");
  async function check(minHeight) {
    await page.waitForFunction((min) => {
      const p = document.querySelector(".paper")?.getBoundingClientRect(),
        b = document.querySelector(".canvasBox")?.getBoundingClientRect();
      return (
        p?.height >= min &&
        p.y >= b.y - 1 &&
        p.bottom <= b.bottom + 1 &&
        p.x >= 0 &&
        p.right <= innerWidth + 1
      );
    }, minHeight);
    assert(
      await page.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth + 1 &&
          document.querySelector("aside").scrollWidth <=
            document.querySelector("aside").clientWidth + 1,
      ),
    );
    return paper.boundingBox();
  }
  await page.locator("canvas").first().waitFor();
  await page.locator(".note").waitFor({ state: "hidden" });
  for (const [width, height] of [
    [375, 667],
    [320, 568],
    [667, 375],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    const big = await check(215);
    await shot("poster" + width);
    await click("Look");
    await panel.waitFor();
    const slider = page.getByRole("slider", { name: "Darkness" });
    await slider.scrollIntoViewIfNeeded();
    await check(170);
    await shot("look" + width);
    const before = await paper.screenshot();
    await slider.press("End");
    await page.waitForFunction(
      () => document.querySelector(".panel").scrollTop > 0,
    );
    assert(!before.equals(await paper.screenshot()));
    await slider.press("Home");
    await click("Look");
    await panel.waitFor({ state: "hidden" });
    await check(Math.floor(big.height) - 2);
    await click("Layers");
    await click("Done");
    await click("Film");
    await click("Expand canvas");
  }
  await page.setViewportSize({ width: 375, height: 667 });
  await click("Text");
  const input = page.getByLabel("Top label");
  await input.fill("LIVE");
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, "height", {
      configurable: true,
      value: 365,
    });
    visualViewport.dispatchEvent(new Event("resize"));
  });
  await check(115);
  await shot("keyboard");
  const field = await input.boundingBox();
  assert(field.y >= 0 && field.y + field.height <= 366);
  await page.evaluate(() => {
    delete visualViewport.height;
    visualViewport.dispatchEvent(new Event("resize"));
  });
  await click("Done");
  await click("Export");
  await page.getByRole("dialog").getByText("Download PNG").waitFor();
  await shot("export");
  await click("Close");
  await page.goto(base + "/dashboard");
  await page.getByText("Continue editing").waitFor();
  await shot("dashboard");
  await click("Create a poster");
  await page.getByRole("dialog").waitFor();
  await shot("search");
  await click("Close");
  await page.addInitScript(() => {
    window.observed = [];
    new MutationObserver(() => {
      for (const label of [
        "Your next design starts here",
        "Loading your library",
      ])
        if (document.body?.innerText.includes(label))
          window.observed.push(label);
    }).observe(document, { subtree: true, childList: true });
  });
  await page.goto(base + "/library");
  await page.getByText("Continue editing").waitFor();
  assert.deepEqual(await page.evaluate(() => [...new Set(window.observed)]), [
    "Loading your library",
  ]);
  await shot("library");
  assert.deepEqual(errors, []);
  console.log("Mobile live canvas, rail, keyboard, studio and library passed");
} finally {
  await browser.close();
  await cleanup();
}
