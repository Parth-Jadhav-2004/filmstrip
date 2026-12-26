// Run with node tests/monthly-preview.mjs. Use --benchmark-only on the baseline.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import Monthly from "./app/Monthly";
      const root = createRoot(document.getElementById("root"));
      window.openStory = (initial, pending) => root.render(
        <Monthly handle="test" initial={initial} pending={pending} close={() => root.unmount()} />
      );
    `,
  },
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  bundle: true,
  write: false,
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
const errors = [];
async function story(
  count,
  delay,
  { drop = false, gated = false, pending = false } = {},
) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://story.test/", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  await page.goto("http://story.test/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(
    ({ count, delay, drop, gated, pending }) => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "orange";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (gated || pending) {
        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, canvas.width, 30);
      }
      const poster = canvas.toDataURL();
      const films = Array.from({ length: count }, (_, i) => ({
        id: String(i + 1),
        type: "movie",
        title: "Film " + i,
        year: "2025",
        date: "2025-01-" + String((i % 28) + 1).padStart(2, "0"),
        rating: 4,
        poster,
      }));
      const wait = () => new Promise((resolve) => setTimeout(resolve, delay));
      const decode = HTMLImageElement.prototype.decode;
      // Allow 20 completions while keeping poster zero outstanding.
      const gates = [0, 21, 28, 40].map(() => Promise.withResolvers());
      window.release = (i) => gates[i].resolve();
      let active = 0;
      window.stats = { started: 0, peak: 0, finished: 0, failed: 0 };
      HTMLImageElement.prototype.decode = async function () {
        if (!this.src.startsWith("data:")) return decode.call(this);
        const index = stats.started++;
        stats.peak = Math.max(stats.peak, ++active);
        if (gated) {
          if (!index) await gates[0].promise;
          if (index >= 21) await gates[1].promise;
          if (index >= 28) await gates[2].promise;
          if (index >= 40) await gates[3].promise;
        }
        await wait();
        active--;
        if (drop && index >= 20) throw Error("disconnected");
        await decode.call(this);
        stats.finished++;
      };
      const fetch = window.fetch;
      window.galleryCalls = 0;
      window.monthCalls = 0;
      window.fetch = async (url, options) => {
        if (url.startsWith("/api/monthly?")) window.monthCalls++;
        if (!url.startsWith("/api/catalog?")) return fetch(url, options);
        if (url.includes("?id=")) {
          window.galleryCalls++;
          return Response.json({ posters: [poster + "#alt"] });
        }
        if (!drop) return Response.json([]);
        await wait();
        stats.failed++;
        throw Error("disconnected");
      };
      window.start = performance.now();
      const log = {
        month: "2025-01",
        months: [],
        source: "api",
        user: "test",
        films,
      };
      if (pending) {
        const suggestion = Promise.withResolvers();
        window.acceptSuggestion = () => suggestion.resolve(log);
        window.openStory(undefined, () => suggestion.promise);
      } else window.openStory(log);
    },
    { count, delay, drop, gated, pending },
  );
  return page;
}
async function ready(page) {
  await page.waitForFunction(() => {
    const img = document.querySelector('img[alt="Monthly Story preview"]');
    return (
      img?.naturalWidth === 1080 &&
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent.includes("Download PNG") && !b.disabled,
      )
    );
  });
  return page.evaluate(() => ({
    ms: Math.round(performance.now() - window.start),
    ...window.stats,
  }));
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const png = "Download PNG",
  zip = "Download all slides as ZIP";
async function download(page, name) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button(page, name).click(),
  ]);
  return readFile(await file.path());
}
async function interactions() {
  const page = await story(60, 5, { gated: true });
  const preview = page.getByAltText("Monthly Story preview");
  const click = (name) => button(page, name).click();
  const release = (i) => page.evaluate((i) => window.release(i), i);
  async function pending() {
    assert.equal(await preview.count(), 0);
    assert(await button(page, png).isDisabled());
    assert.equal(await page.getByText(/Title cards for missing/).count(), 0);
  }
  await page.getByText(/Loading artwork.*20 \/ 60/).waitFor();
  await pending();
  await release(0);
  await ready(page);
  assert(await button(page, zip).isDisabled());
  const original = await download(page, png);
  await page.getByLabel("Credit").fill("Movie club");
  await page.getByRole("checkbox").click();
  const themed = await download(page, png);
  assert(!original.equals(themed));
  await click("Change poster");
  await page.getByRole("slider", { name: "Poster zoom" }).press("End");
  await page.getByText(/Poster zoom.*250%/).waitFor();
  await click("Done editing artwork");
  const edited = await download(page, png);
  assert(!themed.equals(edited));
  await click("Next slide");
  await pending();
  await click("Previous slide");
  assert(edited.equals(await download(page, png)));
  await click("Calendar");
  await pending();
  await release(1);
  await ready(page);
  assert.equal(await page.locator(".storyHit").count(), 28);
  await click("Grid");
  await ready(page);
  await click("Next slide");
  await pending();
  await release(2);
  await ready(page);
  const second = await download(page, png);
  assert(await button(page, zip).isDisabled());
  const url = await preview.getAttribute("src");
  await release(3);
  const files = unzipSync(await download(page, zip));
  assert.equal(await preview.getAttribute("src"), url);
  assert.equal(Object.keys(files).length, 3);
  assert(edited.equals(files["diary-2025-01-01.png"]));
  assert(second.equals(files["diary-2025-01-02.png"]));
  await click("Next slide");
  assert((await download(page, png)).equals(files["diary-2025-01-03.png"]));
  await page.close();
}
async function switchMonth() {
  const page = await story(60, 5, { gated: true });
  await page.route("**/api/monthly?*", (r) =>
    r.fulfill({
      json: {
        month: "2024-12",
        source: "api",
        films: [
          { title: "Unknown", poster: "", date: "2024-12-02", rating: 2 },
        ],
      },
    }),
  );
  await page.evaluate(() => window.release(0));
  await ready(page);
  await button(page, "Previous month").click();
  await page.getByText(/Title cards for missing artwork.*1/).waitFor();
  await ready(page);
  const before = await download(page, png);
  const started = await page.evaluate(() => stats.started);
  await page.evaluate(() => [1, 2, 3].forEach(window.release));
  await page.waitForFunction(() => stats.finished === stats.started);
  assert.equal(await page.evaluate(() => stats.started), started);
  assert.equal(await page.locator(".storyHit").count(), 1);
  assert(before.equals(await download(page, png)));
  await page.close();
}
async function lateEncodes() {
  const page = await story(24, 5, { pending: true });
  await page.getByText("Loading diary…").waitFor();
  await page.evaluate(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => {
      window.shared = files[0];
    };
    window.acceptSuggestion();
  });
  await ready(page);
  assert.equal(await page.evaluate(() => window.monthCalls), 0);
  const press = (name) => button(page, name).press("Enter");
  for (let i = 0; i < 2; i++) {
    await press("Change poster");
    await button(page, "Poster option 2").waitFor();
    if (i === 0) await press("Done editing artwork");
  }
  assert.equal(await page.evaluate(() => window.galleryCalls), 1);
  const before = await download(page, png);
  // Delay real PNG callbacks so an older keyboard edit finishes last.
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    window.encodes = [];
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      encode.call(this, (blob) => window.encodes.push(() => callback(blob)));
    };
    window.resume = () => {
      HTMLCanvasElement.prototype.toBlob = encode;
    };
  });
  const zoom = page.getByRole("slider", { name: "Poster zoom" });
  await zoom.press("ArrowRight");
  await page.waitForFunction(() => window.encodes.length === 1);
  for (const name of [png, zip, "Share"])
    assert(await button(page, name).isDisabled());
  await zoom.press("End");
  await page.waitForFunction(() => window.encodes.length === 2);
  await page.evaluate(() => window.encodes[1]());
  await ready(page);
  const latest = await download(page, png);
  assert(!latest.equals(before));
  await page.evaluate(() => window.encodes[0]());
  await press("Share");
  assert(
    latest.equals(
      Buffer.from(
        await page.evaluate(async () =>
          Array.from(new Uint8Array(await window.shared.arrayBuffer())),
        ),
      ),
    ),
  );
  const archive = page.waitForEvent("download");
  await press(zip);
  await page.waitForFunction(() => window.encodes.length === 3);
  assert(await zoom.isDisabled());
  assert(await button(page, "Upload poster").isDisabled());
  assert(await page.locator("input[type=file]").isDisabled());
  assert(await button(page, "Next slide").isDisabled());
  await page.evaluate(() => {
    window.resume();
    window.encodes[2]();
  });
  const files = unzipSync(await readFile(await (await archive).path()));
  assert(latest.equals(files["diary-2025-01-01.png"]));
  await press("Next slide");
  assert((await download(page, png)).equals(files["diary-2025-01-02.png"]));
  await press("Previous slide");
  assert(latest.equals(await download(page, png)));
  await page.close();
}
try {
  const benchmarkOnly = process.argv.includes("--benchmark-only");
  for (const [count, delay, drop = false] of [
    [10, 80],
    [42, 80],
    [400, 80],
    [400, 50, true],
    [1200, 25],
  ]) {
    const page = await story(count, delay, { drop });
    const first = await ready(page);
    console.log(JSON.stringify({ count, delay, drop, first }));
    assert(first.peak <= 5);
    assert(first.finished >= (count === 42 ? 14 : Math.min(count, 20)));
    if (!benchmarkOnly && count >= 400) {
      assert(first.finished + first.failed < count);
      assert(await button(page, zip).isDisabled());
      if (drop) {
        const url = await page
          .getByAltText("Monthly Story preview")
          .getAttribute("src");
        await page
          .getByText("Title cards for missing artwork · 380", { exact: true })
          .waitFor();
        assert(await button(page, zip).isEnabled());
        assert.equal(
          await page.getByAltText("Monthly Story preview").getAttribute("src"),
          url,
        );
      }
    }
    await page.close();
  }
  if (!benchmarkOnly) {
    await interactions();
    await switchMonth();
    await lateEncodes();
  }
  assert.deepEqual(errors, []);
  if (!benchmarkOnly)
    console.log("Monthly Story progressive preview and exports passed");
} finally {
  await browser.close();
}
