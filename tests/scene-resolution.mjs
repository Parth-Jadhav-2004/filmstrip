// Run with CHROME_PATH set if Chromium isn't installed by Playwright.
// Pass --baseline to measure the original checkout without enforcing the pixel budget.
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { buildSync } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
const root = process.cwd();
const baseline = process.argv.includes("--baseline");
const script = `
import {createRoot} from "react-dom/client";
import Studio from "./app/Studio";
import {createDiary} from "./app/diary";
import {start} from "./app/model";
import {defaults,draftKey} from "./app/profile";
import {set} from "idb-keyval";
const root=createRoot(document.getElementById("main"));
const member={...defaults('Test'),handle:"",owner:"local",step:4};
window.load=async (size,template)=>{
  const project={...start,style:{...start.style,size,template}};
  await set(draftKey(member.owner)+":"+size,{version:2,project,modified:Date.now()});
  root.render(<Studio key={size} member={member} id={size} flow={createDiary("")}/>);
};
`;
const bundle = buildSync({
  stdin: { contents: script, resolveDir: root, loader: "tsx" },
  jsx: "automatic",
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.__NEXT_ROUTER_BASEPATH": '""',
  },
  bundle: true,
  minify: true,
  write: false,
}).outputFiles[0].text;
(async () => {
  const css =
    (
      await postcss([tailwind()]).process(
        readFileSync("app/style.css", "utf8"),
        { from: join(root, "app/style.css") },
      )
    ).css +
    ["studio", "mobile", "mobile-account", "mobile-tools", "gallery"]
      .map((f) => readFileSync("app/" + f + ".css", "utf8"))
      .join("\n");
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
  });
  try {
    for (const [rate, dpr, width, height] of [
      [1, 2, 375, 667],
      [1, 3, 390, 844],
      [1, 1, 1280, 800],
      [6, 2, 375, 667],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: dpr,
      });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", (r) => {
        const pathname = new URL(r.request().url()).pathname;
        if (pathname === "/")
          return r.fulfill({
            contentType: "text/html",
            body: '<!DOCTYPE html><html style="--screen:100dvh"><body><div id="main"></div></body></html>',
          });
        if (
          /^\/(film\/[a-z0-9.-]+|templates\/[a-z0-9.-]+|letterboxd-dots.svg|filmstrip.svg)$/.test(
            pathname,
          )
        )
          return r.fulfill({ path: join(root, "public", pathname) });
        if (pathname === "/api/library")
          return r.fulfill({ json: { modified: 1 } });
        return r.abort();
      });
      await page.goto("https://bench.test/");
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: "window.process={env:{}};" + bundle });
      const cdp = await page.context().newCDPSession(page);
      const size = "Story",
        template = "Premiere";
      await page.evaluate(([s, t]) => window.load(s, t), [size, template]);
      await page.waitForFunction(
        (h) =>
          window.Konva?.stages[0]?.height() === h &&
          !document.querySelector(".note"),
        size === "Story" ? 1920 : 1350,
      );
      await page.waitForTimeout(280);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
      const stats = await page.evaluate(async () => {
        const stage = window.Konva.stages[0],
          layer = stage.getLayers()[0],
          canvas = layer.getNativeCanvasElement(),
          target =
            layer.findOne("#rating") ||
            layer.findOne("#title") ||
            layer.findOne("#poster") ||
            layer.findOne("#credit");
        const initial = target.x(),
          rect = canvas.getBoundingClientRect(),
          shown = rect.width * rect.height * devicePixelRatio ** 2;
        const frames = [],
          draws = [];
        let start;
        layer.on("beforeDraw.perf", () => (start = performance.now()));
        layer.on("draw.perf", () =>
          draws.push(Math.round(performance.now() - start)),
        );
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        await frame();
        for (let i = 0; i < 10; i++) {
          const t = performance.now();
          target.x(initial + i + 1);
          await frame();
          frames.push(Math.round(performance.now() - t));
        }
        await frame();
        return {
          target: target.id(),
          width: rect.width,
          height: rect.height,
          backing: canvas.width * canvas.height,
          shown: Math.round(shown),
          ratio: (canvas.width * canvas.height) / shown,
          frames,
          draws,
        };
      });
      console.log({
        width,
        dpr,
        rate,
        pixels: stats.backing,
        medianFrameMs:
          (stats.frames.sort((a, b) => a - b)[4] + stats.frames[5]) / 2,
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      assert.equal(stats.target, "rating");
      if (!baseline)
        assert(
          Math.abs(stats.ratio - 1) < 0.015,
          "Live canvas should fit the visible pixels",
        );
      const zoom = await page.evaluate(async () => {
        const stage = window.Konva.stages[0],
          layer = stage.getLayers()[0];
        const output = () => layer.toCanvas({ pixelRatio: 1 }).toDataURL();
        const before = output();
        const oldWidth = layer.getNativeCanvasElement().width;
        document.querySelector('[aria-label="Zoom in"]').click();
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        return {
          unchanged: output() === before,
          oldWidth,
          newWidth: layer.getNativeCanvasElement().width,
          hit: layer.getHitCanvas().getPixelRatio(),
        };
      });
      assert(zoom.unchanged);
      assert.equal(zoom.hit, 1);
      if (!baseline) assert(zoom.newWidth > zoom.oldWidth);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
