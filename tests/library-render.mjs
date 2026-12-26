// node tests/library-render.mjs — Chromium only, no Next build or account required.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

// Mount the production component with real IndexedDB, project merging and dialogs.
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { get, setMany } from "idb-keyval";
      import Home from "./app/Home";
      import { defaults, draftKey, projectPrefix } from "./app/profile";
      const member = { ...defaults("Tester"), owner: "test", step: 4, handle: "" };
      const root = createRoot(document.querySelector("#root"));
      window.show = path => root.render(<Home member={member} path={path} flow={{}}
        openDraft={(id, revision) => window.opened = {id, revision}} />);
      window.newDraft = () => get(draftKey(member.owner) + ":" + location.pathname.split("/").pop());
      window.seed = ({drafts, projects}) => setMany([
        ...drafts.map(row => [draftKey(member.owner) + ":" + row.id, row]),
        ...projects.map(row => [projectPrefix(member.owner) + row.id, row])
      ].map(([key, {name, ...row}]) => [key, {...row, project: { films: [{title: name}] }}]));
    `,
  },
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  bundle: true,
  minify: true,
  write: false,
  plugins: [
    {
      name: "standins",
      setup(builder) {
        builder.onResolve(
          {
            filter:
              /^(@clerk\/nextjs|next\/link|next\/dynamic|\.\/(Studio|Monthly|Poster|Source))$/,
          },
          ({ path }) => ({ path, namespace: "stub" }),
        );
        builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({
          resolveDir: process.cwd(),
          contents:
            path === "next/dynamic"
              ? 'import {lazy} from "react"; export default load => lazy(async () => ({default: await load()}))'
              : 'export const useClerk = () => ({}); export default "a"',
        }));
      },
    },
  ],
});
const css = async (name) => readFile("app/" + name + ".css", "utf8");
const base = await postcss([tailwind()]).process(await css("style"), {
  from: "app/style.css",
});
const styles = [
  base.css,
  ...(await Promise.all(
    ["studio", "mobile", "mobile-account", "mobile-tools", "gallery"].map(css),
  )),
].join("\n");
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  for (const [count, rate, offline] of [
    [6, 1],
    [24, 1],
    [1500, 1],
    [500, 6],
    [49, 1],
    [49, 1, true],
  ]) {
    const width = offline ? 320 : rate > 1 ? 390 : 1440;
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const rows = (name) =>
      Array.from({ length: count }, (_, i) => ({
        id: String(i),
        modified: 1700000000000 - i,
        name: name + " " + i,
      }));
    const data = { drafts: rows("Draft"), projects: rows("Copy") };
    await page.route("**/*", (route) => {
      if (route.request().resourceType() === "document")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html class="dark"><div id="root"></div></html>',
        });
      if (offline || !route.request().url().endsWith("/api/library"))
        return route.abort();
      const { action, id, draft, modified } = route.request().postDataJSON();
      if (action === "list") return route.fulfill({ json: data });
      if (
        action === "remove" &&
        draft &&
        modified === data.drafts.at(-1).modified &&
        id === data.drafts.at(-1).id
      ) {
        data.drafts.pop();
        return route.fulfill({ json: {} });
      }
      if (action === "pull" && !draft)
        return route.fulfill({
          json: { project: { films: [{ title: data.projects[id].name }] } },
        });
      return route.abort();
    });
    await page.goto("https://library.test/");
    await page.addStyleTag({ content: styles });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    if (offline) await page.evaluate((data) => window.seed(data), data);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    // Report timings for inspection. Assert the render bound independently of host load.
    const metrics = await page.evaluate(async (offline) => {
      const frame = () => new Promise(requestAnimationFrame);
      const start = performance.now();
      window.show("library");
      while (!document.querySelector(".work")) {
        if (performance.now() - start > 10000)
          throw Error("Library failed to render");
        await frame();
      }
      await frame();
      await frame();
      const end = performance.now();
      const response = performance.getEntriesByName(
        location.origin + "/api/library",
      )[0];
      return {
        mountMs: Math.round(end - start),
        listToPaintMs: offline ? null : Math.round(end - response.responseEnd),
        tiles: document.querySelectorAll(".work").length,
        nodes: document.querySelectorAll("*").length,
      };
    }, !!offline);
    console.log({ items: count * 2, rate, offline: !!offline, ...metrics });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    assert.equal(metrics.tiles, Math.min(24, count) * 2);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const search = page.getByRole("searchbox", {
      name: "Search library by name",
    });
    if (count <= 24) {
      assert.equal(await page.locator(".shelfPages").count(), 0);
      assert.equal(await search.count(), 0);
    } else {
      if (offline) await page.getByText(/Cloud library unavailable/).waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      const last = count - 1;
      await button("Last page of drafts").press("Enter");
      assert(
        await button("Last page of drafts").evaluate(
          (el) => el === document.activeElement,
        ),
      );
      await search.fill("  dRaFT " + last + "  ");
      await page.getByText("Draft " + last, { exact: true }).waitFor();
      assert.equal(await page.locator(".work").count(), 1);
      await page.getByText("No matching saved copies").waitFor();
      await search.fill("copy " + last);
      await page.getByText("Copy " + last, { exact: true }).waitFor();
      await page.getByText("No matching drafts").waitFor();
      await search.fill("not in this library");
      assert.equal(await page.locator(".work").count(), 0);
      await search.press("Escape");
      await page.getByText("Draft 0", { exact: true }).waitFor();
      await search.fill("Draft");
      await button("Next page of drafts").press("Enter");
      await page.getByText("Draft 24", { exact: true }).waitFor();
      await search.clear();
      await page.getByText("Draft 0", { exact: true }).waitFor();
      await button("Next page of drafts").press("Enter");
      await page.getByText("Draft 24", { exact: true }).waitFor();
      await button("Last page of saved copies").press("Space");
      await page.getByText("Copy " + (count - 1), { exact: true }).waitFor();
      if (width <= 390) {
        await button("Saved").click();
        assert.equal(
          await page.locator('[data-copies="false"]').isVisible(),
          false,
        );
        await button("Drafts").click();
        assert.equal(
          await page.locator('[data-copies="true"]').isVisible(),
          false,
        );
        await button("All").click();
      }
      await page.getByText("Draft 24", { exact: true }).waitFor();
      await button("Last page of drafts").press("Enter");
      await page.keyboard.press("Tab");
      assert.equal(
        await page.locator(".tile:focus span").first().textContent(),
        "Draft " + (last - (last % 24)),
      );
      await page
        .getByText("Draft " + last, { exact: true })
        .locator("..")
        .press("Enter");
      assert.deepEqual(await page.evaluate(() => window.opened), {
        id: String(last),
        revision: offline ? undefined : data.drafts[last].modified,
      });
      if (count === 49) {
        await button("Delete draft Draft 48").press("Enter");
        await button("Delete draft").press("Enter");
        await page.getByText("Draft 47", { exact: true }).waitFor();
        await page
          .locator(".tile:focus")
          .getByText("Draft 24", { exact: true })
          .waitFor();
        assert.equal(
          await page.locator('[data-copies="false"] .work').count(),
          24,
        );
        assert(await button("Last page of drafts").isDisabled());
        if (!offline) {
          // A later sync restores page three. Keep the user on page two.
          data.drafts.push({
            ...data.drafts.at(-1),
            id: "restored",
            name: "Restored",
          });
          await button("Manage projects").click();
          await page
            .getByRole("dialog")
            .getByRole("button", { name: "Close" })
            .click();
          await page.getByText("Page 2 of 3", { exact: true }).waitFor();
          await page.getByText("Draft 47", { exact: true }).waitFor();
          await page.getByText("Copy 48", { exact: true }).waitFor();
        }
      }
      await button("Previous page of drafts").click();
      await button("First page of saved copies").click();
      await page.getByText("Copy 0", { exact: true }).waitFor();
      await button("Last page of drafts").press("Enter");
      await button("Last page of saved copies").press("Enter");
      await page.evaluate(() => window.show("dashboard"));
      await page.locator('[data-screen="dashboard"]').waitFor();
      assert.deepEqual(
        await page
          .locator(".work .tile > span:first-of-type")
          .allTextContents(),
        ["Draft", "Copy"].flatMap((name) =>
          Array.from({ length: 6 }, (_, i) => name + " " + i),
        ),
      );
      assert.equal(await search.count(), 0);
      assert.equal(await page.locator(".shelfPages").count(), 0);
      await page.evaluate(() => window.show("library"));
      await page.getByText("Draft 0", { exact: true }).waitFor();
      await button("Last page of saved copies").click();
      await page
        .getByText("Copy " + last, { exact: true })
        .locator("..")
        .press("Enter");
      await page.waitForURL("**/editor/*");
      const draft = await page.evaluate(() => window.newDraft());
      assert.equal(draft.project.films[0].title, "Copy " + last);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
