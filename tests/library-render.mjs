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
      import { openDraft } from "./app/cloud";
      import { defaults, draftKey, projectPrefix, guestOwner } from "./app/profile";
      window.seedGuest = () => setMany([
        [draftKey(guestOwner) + ":local", { project: { films: [{ title: "Guest draft" }] }, modified: 15 }],
        [projectPrefix(guestOwner) + "keep", { project: { films: [{ title: "Guest copy" }] }, name: "Guest copy", id: "keep", modified: 20 }],
      ]);
      const member = { ...defaults("Tester"), owner: "test", step: 4, handle: "" };
      const root = createRoot(document.querySelector("#root"));
      const confirmed = {current:null};
      window.show = path => root.render(<Home confirmed={confirmed} member={member} path={path} flow={{}}
        openDraft={(id, revision) => window.opened = {id, revision}} />);
      window.newDraft = () => get(draftKey(member.owner) + ":" + location.pathname.split("/").pop());
      window.edit = () => {
        root.render(null);
        return openDraft(member.owner, window.opened.id, window.opened.revision);
      };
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
    [
      "studio",
      "mobile",
      "mobile-account",
      "mobile-tools",
      "gallery",
      "workspace-controls",
      "tool-rail",
      "profile-settings",
    ].map(css),
  )),
].join("\n");
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  for (const failRefresh of [false, true]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const keep = { id: "keep", name: "Avengers", modified: 500 };
    const remove = { id: "remove", name: "Delete me", modified: 400 };
    const drafts = [keep, remove];
    const seen = [];
    const copies = [];
    const pushed = [];
    let gate;
    function holdList() {
      const started = Promise.withResolvers();
      const pending = Promise.withResolvers();
      gate = { started, pending };
      return { requested: started.promise, release: pending.resolve };
    }
    await page.route("**/*", async (route) => {
      if (route.request().resourceType() === "document")
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div>',
        });
      if (route.request().url().endsWith("/film/p0.jpg"))
        return route.fulfill({ path: "public/film/p0.jpg" });
      if (!route.request().url().endsWith("/api/library")) return route.abort();
      const request = route.request().postDataJSON();
      seen.push(request.action);
      if (request.action === "list") {
        if (gate) {
          gate.started.resolve();
          await gate.pending.promise;
          if (failRefresh) return route.abort();
        }
        return route.fulfill({ json: { projects: copies, drafts } });
      }
      if (request.action === "push" && !failRefresh) {
        pushed.push(request);
        const { id, name, modified } = request.item;
        (request.draft ? drafts : copies).push({ id, name, modified });
        return route.fulfill({ json: { modified } });
      }
      if (request.action === "previews")
        return route.fulfill({ json: [{ ...keep, thumb: "/film/p0.jpg" }] });
      if (
        request.action === "remove" &&
        request.id === remove.id &&
        request.modified === remove.modified
      ) {
        drafts.pop();
        return route.fulfill({ json: {} });
      }
      if (request.action === "pull" && request.id === keep.id)
        return route.fulfill({
          json: {
            revision: keep.modified,
            item: {
              ...keep,
              project: {
                films: [{ title: keep.name, poster: "/film/p0.jpg" }],
              },
            },
          },
        });
      return route.abort();
    });
    await page.goto("https://library.test/library");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    if (!failRefresh) await page.evaluate(() => window.seedGuest());
    await page.evaluate(() => {
      window.frames = [];
      new MutationObserver(() =>
        window.frames.push(
          [...document.querySelectorAll(".tile > span:first-of-type")].map(
            (el) => el.textContent,
          ),
        ),
      ).observe(document.querySelector("#root"), {
        childList: true,
        subtree: true,
      });
      return window.seed({
        drafts: [
          { id: "old", name: "Dune", modified: 200, revision: 200 },
          { id: "local", name: "Device only", modified: 100 },
        ],
        projects: [],
      });
    });
    const show = () => page.evaluate(() => window.show("library"));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const avengers = page.getByText("Avengers", { exact: true });
    const frames = () => page.evaluate(() => window.frames.splice(0));
    await show();
    await avengers.waitFor();
    assert((await frames()).every((row) => !row.includes("Dune")));
    await page.waitForFunction(
      () => document.querySelector(".tile img")?.naturalWidth > 0,
    );
    const refresh = holdList();
    await button("Delete draft Delete me").click();
    await button("Delete draft").click();
    await refresh.requested;
    await page.getByText(/Deleting draft/).waitFor();
    const names = () =>
      page.locator(".tile > span:first-of-type").allTextContents();
    const expected = ["Avengers", "Device only"];
    assert.deepEqual(await names(), expected);
    refresh.release();
    await page.getByText(/Deleting draft/).waitFor({ state: "hidden" });
    if (failRefresh)
      await page.getByText(/Cloud library unavailable/).waitFor();
    assert.deepEqual(await names(), expected);
    assert(
      (await frames()).every(
        (row) => row.includes("Avengers") && !row.includes("Dune"),
      ),
    );
    await page.waitForFunction(
      () => document.querySelector(".tile img")?.naturalWidth > 0,
    );
    assert(
      !seen.includes("pull"),
      "preview must not download an editable project",
    );
    await avengers.click();
    await page.evaluate(() => window.edit());
    await avengers.waitFor({ state: "hidden" });
    if (failRefresh) {
      // A newer revision saved in the editor must survive a failed listing.
      await page.evaluate(() =>
        window.seed({
          drafts: [
            {
              id: "keep",
              name: "Edited Avengers",
              modified: 700,
              revision: 700,
            },
            { id: "new", name: "New draft", modified: 600, revision: 600 },
            {
              id: "pending",
              name: "Offline edit",
              modified: 300,
              revision: 250,
              pending: "unsent",
            },
          ],
          projects: [],
        }),
      );
    }
    const returning = holdList();
    await show();
    await returning.requested;
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    returning.release();
    await page.getByText("Device only", { exact: true }).waitFor();
    assert.deepEqual(
      await names(),
      failRefresh
        ? ["Edited Avengers", "New draft", "Offline edit", "Device only"]
        : expected,
    );
    assert((await frames()).every((row) => !row.includes("Dune")));
    if (!failRefresh) {
      gate = undefined;
      await button("Copy to my account").click();
      await button("Cancel").click();
      assert.equal(pushed.length, 0);
      assert.deepEqual(await names(), expected);
      await button("Copy to my account").click();
      await button("Copy designs").click();
      await page.getByText("Guest draft", { exact: true }).waitFor();
      await page.getByText("Guest copy", { exact: true }).waitFor();
      assert.equal(pushed.length, 2);
      assert(
        pushed.every(
          (req) => req.owner === "test" && !["local", "keep"].includes(req.id),
        ),
      );
      assert.equal(await button("Copy to my account").count(), 0);
      await avengers.waitFor();
    }
    await page.close();
  }
  console.log(
    "Draft deletion, failed refresh, editor return and cloud thumbnails passed",
  );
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
    const batches = [];
    await page.route("**/*", (route) => {
      if (route.request().resourceType() === "document")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html class="dark"><div id="root"></div></html>',
        });
      if (offline || !route.request().url().endsWith("/api/library"))
        return route.abort();
      const { action, id, draft, modified, ids } = route
        .request()
        .postDataJSON();
      if (action === "list") return route.fulfill({ json: data });
      if (action === "previews") {
        batches.push(ids);
        return route.fulfill({ json: [] });
      }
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
    if (offline) assert.equal(batches.length, 0);
    else {
      assert(batches.length >= 2);
      assert(batches.every((ids) => ids.length && ids.length <= 24));
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
