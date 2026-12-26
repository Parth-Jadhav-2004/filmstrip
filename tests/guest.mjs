import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { base } from "./session.mjs";
import { demo } from "../app/model.ts";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } });
page.setDefaultTimeout(12000);
const errors = [];
const privateRequests = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => {
  const path = new URL(r.url()).pathname;
  if (/^\/api\/(library|monthly|admin|diary\/sync)/.test(path))
    privateRequests.push(path);
});
const button = (name) =>
  page.getByRole("button", { name, exact: true }).first();
const click = (name) => button(name).click();
const link = (name) =>
  page.getByRole("link", { name, exact: true }).first().click();
const dialog = page.getByRole("dialog");
const title = page.getByRole("textbox", { name: "Title", exact: true });
const saved = () => page.locator(".saved[title='Saved locally']").waitFor();
const visit = (path) =>
  page.goto(base + path, { waitUntil: "domcontentloaded" });
async function checkReviewFields(stacked) {
  const [date, user] = await Promise.all(
    ["Watched date", "Letterboxd username"].map((label) =>
      page.getByLabel(label, { exact: true }).boundingBox(),
    ),
  );
  assert(date && user, "Both diary fields must be visible");
  if (stacked) {
    assert(
      user.y >= date.y + date.height + 8,
      "Leave space for the username label",
    );
    assert.equal(user.x, date.x);
    assert.equal(user.width, date.width);
  } else {
    assert(
      user.x >= date.x + date.width + 8,
      "Keep a gap between diary fields",
    );
  }
}
async function checkArtworkGrid() {
  const gallery = page.locator("aside .gallery");
  await gallery.waitFor();
  const tiles = await gallery
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().toJSON()),
    );
  assert.equal(tiles.length, 6);
  assert.equal(tiles[0].top, tiles[2].top);
  assert(tiles[3].top > tiles[0].bottom);
  assert.equal(tiles[3].top, tiles[5].top);
  assert(await gallery.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const viewAll = await button("View all 9 backdrops").boundingBox();
  assert(viewAll.y > tiles[5].bottom, "View all should follow both rows");
}
async function accountPrompt(action, heading) {
  const trigger = button(action);
  await trigger.click();
  const prompt = page.getByRole("dialog", { name: heading, exact: true });
  await prompt.waitFor();
  for (const [name, href] of [
    ["Sign up", "/signup"],
    ["Log in", "/login"],
  ]) {
    assert.equal(
      await prompt.getByRole("link", { name }).getAttribute("href"),
      href,
    );
  }
  await page.keyboard.press("Escape");
  await prompt.waitFor({ state: "hidden" });
  await page.waitForFunction(
    (el) => el === document.activeElement,
    await trigger.elementHandle(),
  );
}
async function downloadPng() {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    click("Download PNG"),
  ]);
  assert.equal(
    (await readFile(await file.path())).subarray(1, 4).toString(),
    "PNG",
  );
}
try {
  const entry = {
    ...demo,
    title: "Test film",
    date: "2026-06-01",
    user: "guest_test",
    year: "2025",
    id: "335984",
    poster: "/templates/cinema.webp",
    rating: 4,
    review: "",
    posters: ["/templates/cinema.webp"],
    stills: [],
    logos: [],
  };
  await page.route("**/api/diary?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    assert.equal(params.get("user").replace(/^@/, ""), "guest_test");
    return route.fulfill({
      json: params.has("view")
        ? { films: [entry], source: "feed", month: "" }
        : [
            entry,
            ...["Two", "Three", "Four"].map((title) => ({ ...entry, title })),
          ],
    });
  });
  await page.route("**/api/catalog?*", (route) =>
    route.fulfill({
      json: new URL(route.request().url()).searchParams.has("id")
        ? demo
        : [demo],
    }),
  );
  await visit("/");
  await link("Create a poster");
  await dialog.getByLabel("Film or series title").fill("Blade Runner");
  await dialog.getByText(demo.title, { exact: true }).first().click();
  await page.locator("canvas").first().waitFor();
  await checkArtworkGrid();
  await click("Text");
  await checkReviewFields(false);
  await title.fill("Local edit");
  await saved();
  await click("Export");
  await downloadPng();
  await dialog.waitFor({ state: "hidden" });
  await click("Projects");
  assert.equal(await button("Account").count(), 0);
  await page.getByLabel("Project name").fill("Local copy");
  await click("Save copy");
  await dialog.getByText("Saved locally").waitFor();
  await click("Close");
  await link("Filmstrip dashboard");
  await link("Library");
  await page.getByText("Saved on this device").waitFor();
  await accountPrompt("Cloud backup", "Back up your designs");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("Local copy", { exact: true }).waitFor();
  await page.getByText("Local edit", { exact: true }).click();
  await click("Text");
  assert.equal(await title.inputValue(), "Local edit");
  await link("Filmstrip dashboard");
  await click("Import from Letterboxd");
  await page
    .getByLabel("Username or review URL")
    .fill("https://letterboxd.com/guest_test/");
  await click("Import");
  await dialog.getByText("Test film", { exact: true }).waitFor();
  await page.setViewportSize({ width: 568, height: 320 });
  const results = dialog.locator(".results");
  const last = results.getByRole("button").last();
  await last.scrollIntoViewIfNeeded();
  assert(
    (await results.boundingBox()).height >= (await last.boundingBox()).height,
    "Landscape diary should have room for a full result",
  );
  await last.click({ trial: true });
  await page.setViewportSize({ width: 1366, height: 840 });
  await click("Use latest four");
  await page.locator("canvas").first().waitFor();
  await click("Export");
  await downloadPng();
  await dialog.waitFor({ state: "hidden" });
  await visit("/monthly");
  await dialog
    .getByText(/@guest_test/)
    .first()
    .waitFor();
  await accountPrompt("Daily sync", "Sync your diary daily");
  await downloadPng();
  await click("Close");
  await click("Edit sample poster");
  await click("Text");
  assert.equal(
    await page.getByLabel("Letterboxd username", { exact: true }).inputValue(),
    "@guest_test",
  );
  await link("Filmstrip dashboard");
  await link("Library");
  await click("Delete draft Local edit");
  await click("Delete draft");
  await button("Delete draft Local edit").waitFor({ state: "detached" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("Local copy", { exact: true }).waitFor();
  assert.equal(await button("Delete draft Local edit").count(), 0);
  await link("Profile");
  await page.locator(".profilePanel").waitFor();
  assert(!/\bGuest\b/i.test(await page.locator("body").innerText()));
  await accountPrompt("Cloud backup", "Back up your designs");
  await click("Letterboxd");
  await button("Unlink").waitFor();
  assert.equal(await button("Sign out").count(), 0);
  await click("Unlink");
  await page.getByText("Changes saved.").first().waitFor();
  await click("Style");
  await click("Minimal");
  await click("Save changes");
  await page.getByText("Changes saved.").first().waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await click("Style");
  assert.equal(await button("Minimal").getAttribute("aria-pressed"), "true");
  await click("Cinematic");
  await click("Save changes");
  await page.getByText("Changes saved.").first().waitFor();
  await visit("/dashboard");
  await button("Import from Letterboxd").waitFor();
  for (const path of ["/", "/library", "/settings", "/create"]) {
    await visit(path);
    await page.locator(".frame").first().waitFor();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 780 });
      await page.evaluate(() => document.fonts.ready);
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1),
        path + " overflows at " + width,
      );
    }
  }
  await click("Edit sample poster");
  await page.locator("canvas").first().waitFor();
  const panel = page.locator("aside .panel");
  const rail = page.getByRole("navigation", { name: "Editor tools" });
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(
      () => document.querySelector(".studio").clientHeight === innerHeight,
    );
    for (const tool of ["Film", "Layout", "Style", "Text", "Layers"]) {
      await click(tool);
      const sections = panel
        .getByRole("group", { name: tool + " tools" })
        .getByRole("button");
      assert.equal(await sections.count(), 3);
      for (const section of await sections.all()) {
        await section.click();
        if (tool === "Text" && (await section.innerText()) === "Review")
          await checkReviewFields(true);
        assert(
          await panel.evaluate(
            (el) =>
              el.scrollHeight <= el.clientHeight + 1 &&
              el.scrollWidth <= el.clientWidth,
          ),
          `${tool} / ${await section.innerText()} overflows at ${width}`,
        );
      }
    }
    await click("Done");
  }
  await click("Film");
  await click("Artwork");
  await checkArtworkGrid();
  await click("View all 9 backdrops");
  await dialog
    .getByRole("button", { name: "Backdrops 8", exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Backdrops 8", pressed: true })
    .waitFor();
  await click("Details");
  await click("4-film grid");
  await click("Add film 2");
  await dialog.getByLabel("Film or series title").waitFor();
  await click("Close");
  await click("Single film");
  await click("Layout");
  await click("View all (13)");
  await dialog.getByRole("button", { name: "Noir", exact: true }).click();
  await panel.getByRole("button", { name: "Noir", pressed: true }).waitFor();
  await click("Style");
  await click("Effects");
  await page.getByRole("slider", { name: "Darkness" }).waitFor();
  await click("Text");
  await click("Review");
  await page.getByLabel("Watched date", { exact: true }).fill("2026-09-29");
  await page
    .getByLabel("Letterboxd username", { exact: true })
    .fill("@moviebuff");
  await checkReviewFields(true);
  await page
    .getByRole("textbox", { name: "Review", exact: true })
    .fill("Test review");
  await click("Layers");
  await click("Appearance");
  await page.getByLabel("Layer color").waitFor();
  await page.setViewportSize({ width: 1366, height: 820 });
  await page.locator(".toolSections").waitFor({ state: "detached" });
  const dock = await rail.boundingBox();
  assert(dock.height > 4 * dock.width && dock.height < 550);
  await button("Layers").press("Home");
  await page.keyboard.press("Enter");
  await rail.getByRole("button", { name: "Film", pressed: true }).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await rail.getByRole("button", { name: "Layout", pressed: true }).waitFor();
  assert.deepEqual(privateRequests, []);
  assert.deepEqual(errors, []);
  console.log(
    "Guest creation, PNG, drafts, copies, diary, monthly, settings, deletion and mobile layout passed",
  );
} catch (error) {
  console.error(
    (await page.locator("body").innerText()).slice(-650),
    errors,
    privateRequests,
  );
  throw error;
} finally {
  await browser.close();
}
