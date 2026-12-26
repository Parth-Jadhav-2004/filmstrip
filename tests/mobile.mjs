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
    [896, 294],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    // Wait for visualViewport and the canvas ResizeObserver after rotation.
    // The previous portrait canvas can briefly pass the containment check.
    await page.waitForFunction(() => {
      const box = document.querySelector(".canvasBox");
      const paper = document.querySelector(".paper").getBoundingClientRect();
      return (
        document.querySelector(".studio").clientHeight === innerHeight &&
        (Math.abs(paper.width - (box.clientWidth - 28)) < 1 ||
          Math.abs(paper.height - (box.clientHeight - 12)) < 1)
      );
    });
    const big = await check(Math.min(215, height - 110));
    await shot("poster" + width);
    const status = page.locator(".topbar .saved");
    assert(await status.locator('span[aria-hidden="true"]').isVisible());
    assert(await status.evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert(await page.locator(".studio nav button svg").first().isVisible());
    if (width > height) {
      const rail = await page.locator(".studio nav").boundingBox();
      assert(rail.x >= big.x + big.width && big.height > height - 115);
    }
    if (width === 320) {
      await click("Preview");
      await page.getByRole("img", { name: "Full poster preview" }).waitFor();
      await click("Close");
      await click("Project options");
      await click("Preview");
      await page.getByRole("img", { name: "Full poster preview" }).waitFor();
      await click("Close");
    }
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
    const handles = paper.locator("canvas").nth(1);
    await handles.waitFor();
    await click("Done");
    await handles.waitFor({ state: "detached" });
    if (width === 390) {
      await click("Layers");
      await handles.waitFor();
      const rect = await paper.boundingBox();
      await page.touchscreen.tap(rect.x + 6, rect.y + 6);
      await handles.waitFor({ state: "detached" });
      const picker = page.getByLabel("Selected layer");
      assert.equal(await picker.innerText(), "No layer selected");
      await picker.tap();
      await page.getByRole("option", { name: "Title", exact: true }).tap();
      await handles.waitFor();
      await click("Layers");
      await handles.waitFor({ state: "detached" });
    }
    await click("Film");
    if (width === 320) {
      await click("Film details");
      await page.waitForFunction(
        () => document.querySelector(".panel").scrollTop > 0,
      );
      await click("Fix match and keep review");
      await page.getByRole("dialog").waitFor();
      await click("Close");
      await click("Done");
      await click("Film");
      await page
        .getByRole("button", { name: "Change film", exact: true })
        .tap();
      await page.getByRole("dialog").waitFor();
      await click("Close");
    }
    if (width > height) {
      const client = await page.context().newCDPSession(page);
      const swipe = async (target) => {
        const box = await target.boundingBox();
        const x = box.x + box.width / 2;
        const touch = (type, y) =>
          client.send("Input.dispatchTouchEvent", {
            type,
            touchPoints: y ? [{ x, y }] : [],
          });
        await touch("touchStart", box.y + box.height - 10);
        for (let i = 1; i <= 8; i++) {
          await touch("touchMove", box.y + box.height - 10 - 16 * i);
          await page.waitForTimeout(32);
        }
        await touch("touchEnd");
      };
      const canvas = page.locator(".canvasBox");
      const original = await paper.screenshot();
      await click("Zoom in");
      await click("Zoom in");
      assert((await paper.boundingBox()).height > big.height * 1.4);
      await swipe(canvas);
      await page.waitForFunction(
        () => document.querySelector(".canvasBox").scrollTop > 50,
      );
      await click("Fit to workspace, current zoom 150%");
      assert.equal(await page.locator(".zoom [aria-live]").innerText(), "100%");
      await check(Math.floor(big.height) - 2);
      assert(original.equals(await paper.screenshot()), "Pan moved artwork");
      await swipe(panel);
      await client.detach();
      await page.waitForFunction(
        () => document.querySelector(".panel").scrollTop > 50,
      );
      const rating = page.getByLabel("Rating out of five");
      const previous = Number(await rating.innerText());
      await click("Decrease rating");
      assert.equal(Number(await rating.innerText()), previous - 0.5);
      await click("Increase rating");
      assert.equal(Number(await rating.innerText()), previous);
      console.log(
        "Landscape zoom, fit, touch scroll and half-star rating passed",
      );
    }
    await click("Done");
  }
  await page.setViewportSize({ width: 375, height: 667 });
  await click("Text");
  const input = page.getByLabel("Top label");
  await input.fill("LIVE");
  assert.deepEqual(
    await input.evaluate((field) => {
      const style = getComputedStyle(field);
      return [style.borderColor, style.outlineColor, style.boxShadow];
    }),
    ["rgb(212, 215, 219)", "rgb(212, 215, 219)", "none"],
  );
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
  const dialog = page.getByRole("dialog");
  await page.evaluate(() => {
    const layer = window.Konva.stages[0].getLayers()[0];
    const original = layer.toCanvas;
    layer.toCanvas = function () {
      layer.toCanvas = original;
      throw Error("Snapshot failed");
    };
  });
  await click("Export");
  await dialog.getByRole("alert").waitFor();
  await click("Retry");
  const action = (name) => dialog.getByRole("button", { name, exact: true });
  await action("Download PNG").waitFor();
  await shot("export");
  await click("Close");

  // Simulate the native sheet without ever sending a file to another app.
  await page.evaluate(() => {
    window.shares = [];
    window.result = "AbortError";
    navigator.canShare = ({ files }) =>
      window.result !== "unsupported" &&
      files.length === 1 &&
      files[0] instanceof File;
    navigator.share = async ({ files: [file] }) => {
      const active = navigator.userActivation.isActive;
      const image = await createImageBitmap(file);
      window.shares.push([
        file.name,
        file.type,
        image.width,
        image.height,
        active,
      ]);
      image.close();
      if (window.result) throw new DOMException("Sheet closed", window.result);
    };
  });
  const downloads = [];
  page.on("download", (file) => downloads.push(file.suggestedFilename()));
  const editorUrl = page.url();
  await click("Export");
  await click("Full preview");
  await dialog.getByRole("img", { name: "Full poster preview" }).waitFor();
  await dialog.getByRole("button", { name: "Export", exact: true }).tap();
  const share = action("Save or share");
  await share.waitFor();
  assert(
    await share.evaluate((button) => button.classList.contains("primary")),
  );
  await share.tap();
  await page.waitForFunction(() => window.shares.length === 1);
  await dialog.locator("button.primary:enabled").waitFor();
  assert.equal(await dialog.getByRole("alert").count(), 0);
  assert.equal(page.url(), editorUrl);
  await click("4K");
  await click("JPG");
  await click("2K");
  await page.evaluate(() => {
    window.result = "NotAllowedError";
  });
  await share.tap();
  await dialog.getByRole("alert").waitFor();
  assert(await action("Download JPG").isEnabled());
  assert.deepEqual(downloads, []);
  await page.evaluate(() => {
    window.result = "";
  });
  await share.tap();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await page.evaluate(() => window.shares), [
    ["blade-runner-2049-4x5.png", "image/png", 1080, 1350, true],
    ["blade-runner-2049-4x5.jpg", "image/jpeg", 1638, 2048, true],
    ["blade-runner-2049-4x5.jpg", "image/jpeg", 1638, 2048, true],
  ]);
  assert.equal(page.url(), editorUrl);
  assert.deepEqual(downloads, []);
  await page.evaluate(() => {
    window.result = "unsupported";
  });
  await click("Export");
  await dialog.locator("button.primary:enabled").waitFor();
  assert.equal(await share.count(), 0);
  const download = page.waitForEvent("download");
  await action("Download JPG").tap();
  assert.equal(
    (await download).suggestedFilename(),
    "blade-runner-2049-4x5.jpg",
  );
  console.log(
    "Mobile image sharing, cancellation, format changes and download fallback passed",
  );
  await page.evaluate(() => {
    window.result = "";
    navigator.share = async ({ files: [file] }) => {
      window.videoShare = [
        file.type,
        file.size > 0,
        navigator.userActivation.isActive,
      ];
      throw new DOMException("Cancelled", "AbortError");
    };
  });
  await click("Export");
  await click("Motion (WebM)");
  await click("Prepare video");
  await action("Share video").tap({ timeout: 20000 });
  await page.waitForFunction(() => window.videoShare);
  assert.deepEqual(await page.evaluate(() => window.videoShare), [
    "video/webm",
    true,
    true,
  ]);
  assert(await action("Download WebM").isEnabled());
  await click("Close");
  await page.goto(base + "/dashboard");
  await page.getByRole("heading", { name: "Continue editing" }).waitFor();
  await shot("dashboard");
  await page.setViewportSize({ width: 320, height: 568 });
  const choose = page.getByRole("button", { name: "Choose a film" });
  await choose.waitFor();
  assert(
    await choose.evaluate(
      (button) => button.getBoundingClientRect().bottom <= innerHeight,
    ),
  );
  const deck = page.locator(".deckStage");
  const name = page.locator(".deckControls strong");
  const first = await name.innerText();
  const box = await deck.boundingBox();
  const client = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  for (const [type, x] of [
    ["touchStart", 200],
    ["touchMove", 160],
    ["touchMove", 85],
    ["touchEnd", 0],
  ]) {
    await client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x ? [{ x, y }] : [],
    });
  }
  await client.detach();
  await page.waitForFunction(
    (start) =>
      document.querySelector(".deckControls strong")?.innerText !== start,
    first,
  );
  await click("Previous style");
  await page.waitForFunction(
    (start) =>
      document.querySelector(".deckControls strong")?.innerText === start,
    first,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Create", exact: true }).tap();
  await click("Poster");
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
  await click("Saved");
  await page.getByRole("button", { name: "Open latest draft" }).waitFor();
  await click("Drafts");
  await page.getByText("Continue editing").waitFor();
  await page.goto(base + "/editor");
  await page.locator("canvas").first().waitFor();
  await click("Project options");
  await page.evaluate(() => {
    window.copyScans = 0;
    const keys = IDBObjectStore.prototype.getAllKeys;
    IDBObjectStore.prototype.getAllKeys = function (...args) {
      if (this.name === "keyval") window.copyScans++;
      return keys.apply(this, args);
    };
  });
  await click("Save a copy");
  await dialog.getByLabel("Copy name").fill("Mobile test copy");
  await click("Save copy");
  await dialog.getByText("Saved to cloud").waitFor();
  assert.equal(await page.evaluate(() => window.copyScans), 0);
  await click("Manage saved copies");
  await action("Mobile test copy").waitFor();
  assert.equal(await page.evaluate(() => window.copyScans), 1);
  assert.deepEqual(errors, []);
  console.log("Mobile live canvas, rail, keyboard, studio and library passed");
} finally {
  await browser.close();
  await cleanup();
}
