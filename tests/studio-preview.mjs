// npm run test:studio-preview with Playwright Chromium or CHROME_PATH.
// All requests stay local. Timings are diagnostic, not machine-specific limits.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { chromium } from "playwright-core";

const bundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { set } from "idb-keyval";
      import Studio from "./app/Studio";
      import { createDiary } from "./app/diary";
      import { start } from "./app/model";
      import { defaults, draftKey } from "./app/profile";
      const member = { ...defaults("Test"), owner: "test", handle: "", step: 4 };
      const film = { ...start.films[0], needsDetails: true };
      const project = { ...start, films: [film, ...start.films.slice(1)],
        style: { ...start.style, template: "Premiere", size: "Story" } };
      set(draftKey(member.owner) + ":test", { version: 2, project, modified: Date.now() })
        .then(() => createRoot(document.querySelector("main")).render(
          <Studio member={member} id="test" flow={createDiary("")} />
        ));
    `,
  },
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  bundle: true,
  minify: true,
  write: false,
}).outputFiles[0].text;
const styles =
  (
    await postcss([tailwind()]).process(readFileSync("app/style.css", "utf8"), {
      from: "app/style.css",
    })
  ).css +
  [
    "studio",
    "mobile",
    "mobile-account",
    "mobile-tools",
    "gallery",
    "workspace-controls",
    "tool-rail",
    "profile-settings",
  ]
    .map((name) => readFileSync("app/" + name + ".css", "utf8"))
    .join("\n");

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const errors = [];
  const uploads = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const details = Promise.withResolvers();
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta name="viewport" content="width=device-width"><main></main>',
      });
    if (path === "/api/library") {
      const { action, item } = route.request().postDataJSON();
      if (action === "push") uploads.push(item);
      return route.fulfill({ json: { modified: 1 } });
    }
    if (path === "/api/catalog") {
      await details.promise;
      return route.fulfill({
        json: {
          title: "Blade Runner 2049",
          director: "Late credit",
          posters: [],
        },
      });
    }
    if (
      /^\/(film\/[\w.-]+|templates\/[\w.-]+|letterboxd-dots.svg|filmstrip.svg)$/.test(
        path,
      )
    )
      return route.fulfill({ path: join("public", path) });
    return route.abort();
  });
  await page.goto("https://studio.test/");
  await page.addStyleTag({ content: styles });
  await page.addScriptTag({ content: bundle });
  await page.locator(".paper canvas").first().waitFor();
  await page.locator(".note").waitFor({ state: "hidden" });
  await page.evaluate(() => {
    window.encodes = 0;
    const encode = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      window.encodes++;
      return encode.apply(this, args);
    };
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  for (const name of ["Preview", "Export"]) {
    const times = [];
    for (let i = 0; i < 5; i++) {
      const time = await button(name).evaluate(async (el) => {
        const frame = () => new Promise(requestAnimationFrame);
        const start = performance.now();
        el.click();
        let preview;
        while (
          !(preview = document.querySelector(
            "[role=dialog] .large, [role=dialog] .exportPic",
          ))
        ) {
          if (performance.now() - start > 15000) throw Error("Missing poster");
          await frame();
        }
        if (preview.decode) await preview.decode();
        await frame();
        await frame();
        return Math.round(performance.now() - start);
      });
      times.push(time);
      await button("Close").evaluate((el) => el.click());
      await page.getByRole("dialog").waitFor({ state: "detached" });
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
    }
    console.log(
      name,
      "6x CPU DPR 3, median ms",
      times.sort((a, b) => a - b)[2],
      times,
    );
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  assert.equal(await page.evaluate(() => window.encodes), 0);

  // Hold a late catalog response until mobile sharing has already prepared a PNG.
  await page.evaluate(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => {
      window.shared = files[0];
    };
  });
  await button("Export").tap();
  await button("Save or share").waitFor();
  details.resolve();
  await page.waitForFunction(() =>
    window.Konva.stages[0]
      .findOne("#meta")
      .findOne("Text")
      .text()
      .includes("Late credit"),
  );
  const preview = page.getByRole("img", { name: "Export preview" });
  const matches = await preview.evaluate((canvas) => {
    const expected = window.Konva.stages[0]
      .getLayers()[0]
      .toCanvas({ pixelRatio: 1 });
    window.pixels = (c) =>
      new Uint32Array(
        c.getContext("2d").getImageData(0, 0, 1080, 1920).data.buffer,
      );
    window.expected = window.pixels(expected);
    window.matches = (c) =>
      c.width === 1080 &&
      c.height === 1920 &&
      window.pixels(c).every((v, i) => v === window.expected[i]);
    return window.matches(canvas);
  });
  await button("Save or share").tap();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const sharedMatches = await page.evaluate(async () => {
    const image = await createImageBitmap(window.shared);
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    image.close();
    return window.matches(canvas);
  });

  const full = page.getByRole("img", { name: "Full poster preview" });
  await button("Text").tap();
  await page.getByLabel("Director or creator").fill("Edited credit");
  await button("Done").tap();
  await page
    .locator(".saved")
    .filter({ hasText: "Saved to cloud" })
    .waitFor({ state: "attached" });
  const edited = uploads.at(-1);
  assert.equal(edited.project.films[0].director, "Edited credit");
  assert.match(edited.thumb, /^data:image\/jpeg;base64,/);
  assert.equal(
    await page.evaluate((thumb) => {
      const layer = window.Konva.stages[0].getLayers()[0];
      return (
        thumb ===
        layer.toDataURL({
          pixelRatio: 0.12,
          mimeType: "image/jpeg",
          quality: 0.8,
        })
      );
    }, edited.thumb),
    true,
    "draft thumbnail should match the composed design",
  );
  await button("Preview").tap();
  assert.equal(await full.evaluate((c) => window.matches(c)), false);
  await button("Close").tap();
  await button("Undo").tap();

  // Simulate a mobile canvas allocation failure after the source was drawn.
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...args) {
      if (this.classList.contains("large")) {
        HTMLCanvasElement.prototype.getContext = original;
        window.failed = this;
        return null;
      }
      return original.apply(this, args);
    };
    const layer = window.Konva.stages[0].getLayers()[0];
    const render = layer.toCanvas;
    layer.toCanvas = function (...args) {
      layer.toCanvas = render;
      return (window.source = render.apply(this, args));
    };
  });
  await button("Preview").tap();
  await button("Retry").tap();
  const retry = await full.evaluate((c) => window.matches(c));
  const shown = await full.elementHandle();
  await button("Close").tap();
  const released = await shown.evaluate(
    (c) => !c.width && !window.source.width && !window.failed.width,
  );
  assert.deepEqual(
    { matches, sharedMatches, retry, released, errors },
    {
      matches: true,
      sharedMatches: true,
      retry: true,
      released: true,
      errors: [],
    },
  );
  console.log(
    "Late credit, mobile preview, share file, edit, undo, retry and cleanup passed",
  );
} finally {
  await browser.close();
}
