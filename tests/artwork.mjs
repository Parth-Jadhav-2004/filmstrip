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

  await click("Text");
  await page.getByLabel("Top label").fill("Just watched");
  await click("Layout");
  await page.locator(".layouts button").filter({ hasText: "Premiere" }).click();
  const logo = "/film/blade-runner-2049.png";
  await layers(logo);
  assert(await page.evaluate(() => !window.Konva.stages[0].findOne("#header")));
  await click("Film");
  const film = {
    id: "335984",
    type: "movie",
    title: "Catalog fixture",
    year: "2017",
    date: "2026-07-16",
    rating: 4.5,
    director: "Denis Villeneuve",
    runtime: "164",
    review: "",
    user: "",
    poster: "/film/p2.jpg",
    posters: ["/film/p2.jpg"],
    still: "/film/b4.jpg",
    stills: ["/film/b4.jpg"],
    logo: "",
    logos: [],
  };
  let galleries = 0;
  await page.route("**/api/catalog?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has("gallery")) {
      galleries++;
      return route.fulfill({
        json: {
          posters: [],
          stills: [],
          logos: [mark, logo],
          languages: { [mark]: "fr", [logo]: "en" },
        },
      });
    }
    return route.fulfill({ json: params.has("id") ? film : [film] });
  });
  await page.locator("button.search").click();
  await page.getByLabel("Film or series title").fill(film.title);
  await page.locator(".results button").first().click();
  await page.waitForFunction((url) => {
    const stage = window.Konva.stages[0];
    return (
      stage.findOne("#badges")?.findOne("Text").text() ===
        "WATCHED 16 JULY 2026" &&
      stage.findOne("#logo")?.findOne("Image").image().src.endsWith(url)
    );
  }, logo);
  assert.equal(galleries, 1);
  await click("Logos");
  await click("Logos 1");
  await page.waitForFunction(
    (url) =>
      window.Konva.stages[0]
        .findOne("#logo")
        ?.findOne("Image")
        .image()
        .src.endsWith(url),
    mark,
  );
  await click("Use title text");
  await page.waitForFunction(() => !!window.Konva.stages[0].findOne("#title"));
  assert.equal(galleries, 1);
  console.log(
    "Premiere logo selection, date, clear header and title fallback passed",
  );
} finally {
  await browser.close();
  await cleanup();
}
