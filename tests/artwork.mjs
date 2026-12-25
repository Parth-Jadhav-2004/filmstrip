import { cleanup, editor, call } from "./session.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const ctx = CanvasRenderingContext2D.prototype;
    const draw = ctx.drawImage,
      clear = ctx.clearRect;
    ctx.clearRect = function (...args) {
      this.canvas.layers = [];
      return clear.apply(this, args);
    };
    ctx.drawImage = function (img, ...args) {
      if (img instanceof HTMLImageElement)
        (this.canvas.layers ??= []).push(new URL(img.src).pathname);
      if (img instanceof HTMLCanvasElement && img.layers)
        (this.canvas.layers ??= []).push(...img.layers);
      return draw.call(this, img, ...args);
    };
  });
  await editor(page);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const layers = async (image) => {
    await page.waitForFunction(
      (url) => document.querySelector("canvas")?.layers?.includes(url),
      image,
      { timeout: 6000 },
    );
    return page
      .locator("canvas")
      .first()
      .evaluate((c) => c.layers);
  };
  const initial = await layers("/film/b0.jpg");
  const mark = await page.locator(".import img").getAttribute("src");
  assert.equal(mark, "/letterboxd-dots.svg");
  assert.ok(
    initial.includes(mark),
    "Editor and poster should use the same Letterboxd artwork",
  );
  await click("Posters");
  await click("Posters 2");
  await layers("/film/p1.jpg");
  await click("Backdrops");
  await click("Backdrops 3");
  const actual = await layers("/film/b2.jpg");
  await click("Posters");
  assert.equal(
    await page
      .getByRole("button", { name: "Posters 2", exact: true })
      .first()
      .getAttribute("aria-pressed"),
    "true",
  );
  assert.ok(
    actual.includes("/film/p1.jpg"),
    "Poster 2 is selected but the canvas only drew " + actual.join(", "),
  );
  await click("Layout");
  assert.equal(
    await page
      .locator(".layouts button")
      .filter({ hasText: "Classic" })
      .getAttribute("aria-pressed"),
    "true",
  );
  await click("Film");
  await click("Backdrops");
  await click("View all 9 backdrops");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Backdrops 8", exact: true })
    .click();
  assert.ok((await layers("/film/b7.jpg")).includes("/film/p1.jpg"));
  await page
    .getByRole("button", { name: "Backdrops 8", pressed: true })
    .waitFor();
  await page
    .locator("aside input[type=file]")
    .setInputFiles("public/film/b4.jpg");
  await page.waitForFunction(() =>
    document
      .querySelector("canvas")
      ?.layers?.some((path) => path.startsWith("image/jpeg;")),
  );
  await page.getByText("Saved locally").waitFor();
  await page.reload();
  const restored = await layers("/film/p1.jpg");
  assert.ok(restored.some((path) => path.startsWith("image/jpeg;")));
  console.log("Both layers survive backdrop selection, upload and reload");
} finally {
  await browser.close();
  await cleanup();
}
