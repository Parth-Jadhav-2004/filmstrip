import { cleanup, editor, call } from "./session.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(14000);
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await editor(page);
  const ready = async () => {
    await page.locator("canvas").first().waitFor();
    await page
      .getByText("Loading artwork…", { exact: true })
      .waitFor({ state: "hidden" });
  };
  await ready();
  for (const name of [
    "Export",
    "Preview",
    "Posters",
    "Backdrops 2",
    "1 stars",
  ]) {
    const button = page.getByRole("button", { name, exact: true }).first();
    const appearance = () =>
      button.evaluate((el) => {
        const style = getComputedStyle(el);
        return [
          style.backgroundColor,
          style.color,
          style.borderColor,
          style.opacity,
          style.transform,
          document.querySelector(".stars").innerHTML,
        ];
      });
    await page.mouse.move(0, 0);
    const before = await appearance();
    await button.hover();
    assert.deepEqual(await appearance(), before, name + " changed on hover");
  }
  await click("Safe zones");
  await click("Layout");
  for (const name of ["Classic", "Editorial", "Split", "Cinema"]) {
    await page
      .locator(".layouts button")
      .filter({ hasText: name })
      .first()
      .click();
    await ready();
  }
  // Both dialogs should show the artwork layer at export resolution, without
  // serializing it or including the editor's guides and selection handles.
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toDataURL;
    window.snapshotEncodes = 0;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      window.snapshotEncodes++;
      return original.apply(this, args);
    };
  });
  async function checkSnapshot(action, w, h) {
    const before = await page.evaluate(() => window.snapshotEncodes);
    await click(action);
    const preview = page.getByRole("dialog").getByRole("img", {
      name: action === "Preview" ? "Full poster preview" : "Export preview",
    });
    await preview.waitFor();
    assert.equal(await page.evaluate(() => window.snapshotEncodes), before);
    const matches = await preview.evaluate(
      (canvas, [w, h]) => {
        if (canvas.width !== w || canvas.height !== h) return false;
        const layer = window.Konva.stages[0].getLayers()[0];
        const pixels = (c) =>
          new Uint32Array(
            c.getContext("2d").getImageData(0, 0, w, h).data.buffer,
          );
        const actual = pixels(canvas);
        const expected = pixels(layer.toCanvas({ pixelRatio: 1 }));
        return actual.every((pixel, i) => pixel === expected[i]);
      },
      [w, h],
    );
    assert(matches, action + " should match the original artwork pixels");
  }
  for (const [name, w, h] of [
    ["Portrait", 1080, 1350],
    ["Story", 1080, 1920],
    ["Square", 1080, 1080],
    ["Wide", 1920, 1080],
  ]) {
    await page.getByRole("combobox", { name: "Canvas format" }).click();
    await page.getByRole("option", { name: new RegExp("^" + name) }).click();
    await ready();
    await checkSnapshot("Preview", w, h);
    await click("Close");
    await checkSnapshot("Export", w, h);
    const data = page.waitForEvent("download");
    await click("Download PNG");
    const file = await data;
    const png = await readFile(await file.path());
    assert.equal(png.readUInt32BE(16), w);
    assert.equal(png.readUInt32BE(20), h);
    console.log("Export checked", file.suggestedFilename(), w, h);
  }
  await click("Style");
  await click("Match artwork");
  await click("Style presets");
  await page.getByPlaceholder("Preset name").fill("Test style");
  await click("Save current style");
  await click("Close");
  await click("Text");
  assert.equal(await page.getByLabel("Top label").inputValue(), "");
  const titleField = page.getByRole("textbox", { name: "Title", exact: true });
  await page.getByRole("combobox", { name: "Canvas format" }).click();
  await page.getByRole("option", { name: /^Portrait/ }).click();
  for (const title of [
    "Avengers: Doomsday",
    "The Lord of the Rings: The Fellowship of the Ring",
    "W".repeat(80),
  ]) {
    await titleField.fill(title);
    // Check the lines Konva actually draws, not just the original title prop.
    const drawn = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const text = stage.findOne("#title").findOne("Text");
      const meta = stage.findOne("#meta");
      return {
        lines: text.textArr.map((line) => line.text),
        width: text.width(),
        available: stage.width() * 0.87,
        bottom: text.getAbsolutePosition().y + text.height(),
        metadata: meta.getAbsolutePosition().y,
      };
    });
    assert.equal(drawn.lines.join(" "), title);
    assert(drawn.width <= drawn.available);
    assert(drawn.bottom <= drawn.metadata);
  }
  await page
    .getByRole("textbox", { name: "Title", exact: true })
    .fill("Test film");
  await page.locator("textarea").fill("One long line. ".repeat(80));
  await page.getByText("Review shortened to fit.").waitFor();
  await page.getByText("Saved locally").waitFor();
  await page.reload();
  await page.getByText("Test film", { exact: true }).first().waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".studio[data-collapsed=true]").waitFor();
  await click("Film");
  await click("Artwork");
  await page
    .locator("aside input[type=file]")
    .setInputFiles("public/film/b4.jpg");
  await page.locator(".gallery img").first().waitFor();
  await page.waitForFunction(() =>
    document.querySelector(".gallery img")?.src.startsWith("data:"),
  );
  await ready();
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await click("Diary");
  await click("Import from Letterboxd");
  await page
    .getByRole("dialog")
    .locator("input[type=file]")
    .setInputFiles({
      name: "diary.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Name,Year,Watched Date,Rating\n" +
          "A,2021,2026-09-25,4\nB,2020,2026-09-24,2\nC,2010,2026-09-24,3\nD,2019,2026-09-21,3.5\nB,2020,2026-09-01,1",
      ),
    });
  await page.getByRole("combobox", { name: "Recap period" }).click();
  await page.getByRole("option", { name: "Week of 2026-09-21" }).click();
  assert.equal(
    await page.getByRole("dialog").locator(".results button").count(),
    4,
  );
  await page.getByRole("combobox", { name: "Recap period" }).click();
  await page.getByRole("option", { name: "All dates" }).click();
  for (const [order, first] of [
    ["Highest rated", "A"],
    ["Most watched", "B"],
  ]) {
    await page.getByRole("combobox", { name: "Recap order" }).click();
    await page.getByRole("option", { name: order }).click();
    assert.equal(await page.locator(".results b").first().innerText(), first);
    assert.equal(await page.locator(".results b").count(), 4);
  }
  await page.route("**/api/catalog?*", (route) => route.fulfill({ json: [] }));
  await click("Use top four");
  await click("Layout");
  await click("Backdrop");
  await page
    .locator("aside input[type=file]")
    .setInputFiles("public/film/b3.jpg");
  await page.getByRole("button", { name: "Remove backdrop" }).waitFor();
  await ready();
  await click("Export");
  await page.getByRole("dialog").getByText("Download PNG").waitFor();
  await click("Close");
  assert.deepEqual(errors, []);
  console.log(
    "Templates, presets, review overflow, saved draft, mobile upload and weekly CSV filter passed",
  );
} finally {
  await browser.close();
  await cleanup();
}
