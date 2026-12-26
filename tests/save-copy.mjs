// node tests/save-copy.mjs (set CHROME_PATH if needed). No server or credentials.
// Use --baseline to verify the old two-scan behavior before applying the fix.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const baseline = process.argv.includes("--baseline");
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { flushSync } from "react-dom";
      import { setMany } from "idb-keyval";
      import { Library } from "./app/Library";
      import { start } from "./app/model";
      import { projectPrefix } from "./app/profile";

      const root = createRoot(document.querySelector("main"));
      const thumb = document.createElement("canvas").toDataURL();
      const stage = { current: { getLayers: () => [{ toDataURL: () => thumb }] } };
      window.scans = [];
      window.seed = async ([count, bytes]) => {
        const data = "data:image/jpeg;base64," + "A".repeat(bytes);
        for (let i = 0; i < count; i += 8) {
          const batch = Array.from({length: Math.min(8, count-i)}, (_, j) => {
            const id = String(i+j);
            const film = {...start.films[0], poster: data + id};
            const project = {...start, films: [film, ...start.films.slice(1)]};
            return [projectPrefix("test")+id, {id, name: "Old "+id, modified: i+j, project, thumb}];
          });
          await setMany(batch);
        }
      };
      window.mount = async mode => {
        flushSync(() => root.render(<Library owner="test" ready
          stage={mode === "home" ? undefined : stage} saveOnly={mode === "mobile"}
          close={() => {}} load={() => {}} />));
        await window.reading;
      };
    `,
  },
  // Time the real IndexedDB reads without keeping their results alive.
  plugins: [
    {
      name: "measure-scans",
      setup(build) {
        build.onResolve({ filter: /^\.\/cloud$/ }, () => ({
          path: "cloud",
          namespace: "probe",
        }));
        build.onLoad({ filter: /.*/, namespace: "probe" }, () => ({
          resolveDir: process.cwd(),
          contents: `
          export * from "./app/cloud";
          import { localEntries as read } from "./app/cloud";
          export function localEntries(...args) {
            const t = performance.now();
            const index = window.scans.push(null) - 1;
            const result = read(...args);
            window.reading = result.then(() => {
              window.scans[index] = Math.round(performance.now()-t);
            });
            return result;
          }
        `,
        }));
      },
    },
  ],
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  bundle: true,
  minify: true,
  write: false,
});

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
async function trial(mode, count, bytes, rate, network) {
  const mobile = mode === "mobile";
  const page = await browser.newPage({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1280, height: 900 },
  });
  page.on("pageerror", console.error);
  await page.route("https://bench.test/", (r) =>
    r.fulfill({ contentType: "text/html", body: "<main></main>" }),
  );
  const requests = [];
  await page.route("**/api/library", async (r) => {
    requests.push(r.request().postDataJSON().action);
    if (network === "slow") await sleep(500);
    if (network === "dropped") return r.abort("connectionreset");
    return r.fulfill({ json: { modified: 42 } });
  });
  await page.goto("https://bench.test/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate((data) => window.seed(data), [count, bytes]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  async function heap() {
    await cdp.send("HeapProfiler.collectGarbage");
    return (await cdp.send("Runtime.getHeapUsage")).usedSize;
  }
  const before = await heap();
  await page.evaluate((mode) => window.mount(mode), mode);
  const retained = (await heap()) - before;
  const scans = () => page.evaluate(() => window.scans);
  const reads = await scans();
  const titles = page.locator(".projectTitle");
  const eager = !mobile || baseline;
  assert.equal(reads.length, eager ? 1 : 0);
  const button = (name) => page.getByRole("button", { name, exact: true });
  if (network === "no-save") {
    if (mobile) await button("Manage saved copies").click();
    await titles.nth(count - 1).waitFor();
    assert.equal((await scans()).length, 1);
    assert.deepEqual(requests, []);
  } else {
    if (!mobile) await titles.nth(count - 1).waitFor();
    await page.getByRole("textbox").fill("Fresh copy");
    const status =
      network === "dropped"
        ? "Saved locally. Cloud sync will retry"
        : "Saved to cloud";
    await button("Save copy").evaluate((el, status) => {
      const start = performance.now();
      const observer = new MutationObserver(() => {
        if (
          document
            .querySelector('[role="status"]')
            ?.textContent.includes(status)
        ) {
          window.saveMs = Math.round(performance.now() - start);
          observer.disconnect();
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      el.click();
    }, status);
    await page.getByText(status).waitFor();
    const saveMs = await page.evaluate(() => window.saveMs);
    assert.ok(Number.isFinite(saveMs));
    const saved = await scans();
    console.log({
      mode,
      count,
      rate,
      network,
      retained,
      mountScansMs: reads,
      saveScansMs: saved.slice(reads.length),
      saveMs,
    });
    assert.deepEqual(requests, ["push"]);
    assert.equal(saved.length, eager ? 2 : 0);
    if (mobile) await button("Manage saved copies").click();
    await page.getByText("Fresh copy", { exact: true }).waitFor();
    assert.equal(await titles.count(), count + 1);
    assert.equal(await titles.first().textContent(), "Fresh copy");
    assert.equal((await scans()).length, eager ? 2 : 1);
  }
  await page.close();
}
try {
  for (const [count, bytes] of [
    [3, 4096],
    [128, 524288],
  ]) {
    await trial("mobile", count, bytes, 1, "fast");
    await trial("mobile", count, bytes, 6, "slow");
    await trial("mobile", count, bytes, 6, "dropped");
  }
  await trial("desktop", 3, 4096, 1, "fast");
  await trial("home", 3, 4096, 1, "no-save");
  await trial("mobile", 3, 4096, 1, "no-save");
} finally {
  await browser.close();
}
