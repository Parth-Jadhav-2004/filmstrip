// Run with node tests/sync-size.mjs. No app server or account required.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const bundle = await build({
  stdin: {
    contents: `
      export { requestLibrary, LibraryError } from "./app/libraryClient";
      export { saveLocal, syncItem, syncWarning, openDraft } from "./app/cloud";
      export { start } from "./app/model";
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  globalName: "client",
  write: false,
});

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage();
  const sent = [];
  let response = "ok";
  await page.route("http://localhost/**", async (route) => {
    const request = route.request();
    if (request.url() !== "http://localhost/api/library")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html>",
      });
    sent.push(request.postDataBuffer().length);
    if (response === "drop") return route.abort();
    if (response === "413") return route.fulfill({ status: 413 });
    if (response === "slow") await new Promise((r) => setTimeout(r, 100));
    return route.fulfill({ json: { modified: 789 } });
  });
  await page.goto("http://localhost/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const tooLarge = {
    status: 413,
    message: "Project too large for cloud storage.",
    warning: "Saved locally. This project is too large to sync.",
  };
  const push = (bytes, name = "Film") =>
    page.evaluate(
      async ([bytes, name]) => {
        const body = { action: "push", item: { name, art: "" } };
        body.item.art = "a".repeat(
          bytes - new Blob([JSON.stringify(body)]).size,
        );
        try {
          return await client.requestLibrary(body);
        } catch (error) {
          if (!(error instanceof client.LibraryError)) throw error;
          return {
            status: error.status,
            message: error.message,
            warning: client.syncWarning(error),
          };
        }
      },
      [bytes, name],
    );
  const unicode = '映画 🎬 "é"';
  assert.deepEqual(await push(8_000_000), { modified: 789 });
  assert.deepEqual(await push(8_000_000, unicode), { modified: 789 });
  assert.deepEqual(await push(8_000_001, unicode), tooLarge);
  assert.deepEqual(sent, [8_000_000, 8_000_000]);
  response = "413";
  assert.deepEqual(await push(100), tooLarge);
  assert.deepEqual(sent, [8_000_000, 8_000_000, 100]);
  sent.length = 0;

  // Use real IndexedDB and the same edit token across retries.
  const save = (size) =>
    page.evaluate(async (size) => {
      const poster = "data:image/jpeg;base64," + "A".repeat(size);
      const project = { ...client.start, films: [...client.start.films] };
      project.films[0] = { ...project.films[0], poster, posters: [poster] };
      await client.saveLocal("test", "draft", true, { project, modified: 123 });
      window.saved = await client.openDraft("test", "draft");
      return !!window.saved.pending;
    }, size);
  const retry = () =>
    page.evaluate(async () => {
      try {
        await client.syncItem("test", "draft", true);
      } catch (error) {
        const local = await client.openDraft("test", "draft");
        if (JSON.stringify(local) !== JSON.stringify(window.saved))
          throw new Error("Failed push changed the local draft");
        return client.syncWarning(error);
      }
    });
  response = "drop";
  assert.equal(await save(4_000_000), true);
  for (let i = 0; i < 3; i++) assert.equal(await retry(), tooLarge.warning);
  assert.equal(sent.length, 0);
  assert.equal(await save(4), true);
  assert.match(await retry(), /Cloud sync will retry/);
  response = "slow";
  assert.equal(await retry(), undefined);
  const local = await page.evaluate(() =>
    client.openDraft("test", "draft", 789),
  );
  assert.equal(local.revision, 789);
  assert.equal(local.pending, undefined);
  assert.equal(local.project.films[0].poster, "data:image/jpeg;base64,AAAA");
  assert.equal(sent.length, 2);
  assert.equal(sent[0], sent[1]);
  response = "ok";
  const result = await page.evaluate(async () => {
    const item = {
      id: "large",
      project: { art: "a".repeat(7_999_000) },
      thumb: "b".repeat(2000),
    };
    return client.requestLibrary({
      action: "push",
      draft: true,
      id: "large",
      item,
    });
  });
  assert.equal(result.modified, 789);
  assert(sent.at(-1) > 7_999_000 && sent.at(-1) < 8_000_000);
  console.log("Sync byte limit, local retries and recovery passed", sent);
} finally {
  await browser.close();
}
