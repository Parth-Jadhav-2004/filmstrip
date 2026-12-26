import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright-core";

// Exercise the real default store in an isolated origin without a running server.
const bundle = await build({
  stdin: {
    contents:
      'export { localEntries, openDraft, saveLocal, syncItem, guestProjects } from "./app/cloud"; export { guestOwner } from "./app/profile"; export { setMany } from "idb-keyval";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  globalName: "device",
  write: false,
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage();
  await page.route("https://local.test/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("https://local.test/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const owner = "a:\uffff";
  const draft = "filmstrip:" + owner + ":draft:";
  const copy = "filmstrip:" + owner + ":project:";
  const legacy = "filmstrip-project-";
  const copies = [copy, copy + "\0", copy + "a:b", copy + "\uffffmore"];
  const drafts = Array.from({ length: 3000 }, (_, i) => draft + i).sort();
  const expected = [
    legacy,
    legacy + "\uffffmore",
    "filmstrip-v1",
    ...drafts,
    ...copies,
  ];
  const excluded = [
    1,
    [copy],
    "filmstrip-project.",
    "filmstrip-v10",
    "filmstrip-v1\0",
    draft.slice(0, -1),
    draft.slice(0, -1) + ";",
    copy.slice(0, -1) + ";",
    "filmstrip:a:project:x",
    "filmstrip:" + owner + "2:draft:x",
  ];
  await page.evaluate(
    async ({ keys, copy, owner }) => {
      await device.setMany([
        ...keys.reverse().map((key) => [key, { key }]),
        [copy + "deleted", null],
        ...Array.from({ length: 10000 }, (_, i) => [
          "filmstrip:other:draft:" + i,
          i,
        ]),
      ]);
      const transactions = new Set();
      const reads = { get: [], getAll: [], getAllKeys: [] };
      const proto = IDBObjectStore.prototype;
      for (const name of ["get", "getAll", "getAllKeys"]) {
        const original = proto[name];
        proto[name] = function (range, ...args) {
          transactions.add(this.transaction);
          reads[name].push([range?.lower, range?.upper, range?.upperOpen]);
          const request = original.call(this, range, ...args);
          if (window.fail && name === "getAll")
            request.addEventListener("success", () => this.transaction.abort());
          return request;
        };
      }
      window.read = async (includeDrafts) => {
        transactions.clear();
        for (const queries of Object.values(reads)) queries.length = 0;
        const rows = await device.localEntries(owner, includeDrafts);
        return { rows, reads, transactions: transactions.size };
      };
    },
    { keys: [...expected, ...excluded], copy, owner },
  );

  for (const includeDrafts of [false, true]) {
    const { rows, reads, transactions } = await page.evaluate(
      (includeDrafts) => window.read(includeDrafts),
      includeDrafts,
    );
    const keys = includeDrafts ? expected : copies;
    assert.deepEqual(
      rows,
      keys.map((key) => [key, { key }]),
    );
    assert.equal(transactions, 1);
    const bounds = [[copy, copy.slice(0, -1) + ";", true]];
    if (includeDrafts)
      bounds.unshift(
        [legacy, "filmstrip-project.", true],
        ["filmstrip-v1", "filmstrip-v1", false],
        [draft, draft.slice(0, -1) + ";", true],
      );
    assert.deepEqual(reads, { get: [], getAll: bounds, getAllKeys: bounds });
  }
  assert.deepEqual(await page.evaluate(() => device.localEntries("empty")), []);
  const transfer = await page.evaluate(async () => {
    const {
      guestOwner,
      openDraft,
      saveLocal,
      localEntries,
      guestProjects,
      syncItem,
    } = device;
    const owned = async () =>
      (await localEntries("member", true)).filter(([key]) =>
        key.startsWith("filmstrip:member:"),
      );
    const project = { films: [{ title: "Local design" }], credit: "@original" };
    await saveLocal(guestOwner, "sample", true, { project, modified: 10 });
    await saveLocal(guestOwner, "copy", false, {
      project,
      name: "Keep me",
      id: "copy",
      modified: 11,
    });
    await syncItem(guestOwner, "sample", true);
    const offered = await guestProjects("member");
    const before = (await owned()).length;
    await Promise.all([
      guestProjects("member", true),
      guestProjects("member", true),
    ]);
    const imported = await owned();
    const guest = await localEntries(guestOwner, true);
    return {
      offered,
      before,
      imported: imported.length,
      fresh: imported.every(
        ([key, item]) =>
          key.endsWith(":" + item.id) &&
          !["sample", "copy"].includes(item.id) &&
          item.pending &&
          !item.revision &&
          item.project.credit === "@original",
      ),
      again: await guestProjects("member"),
      other: await guestProjects("second"),
      originals: guest.length,
      localOnly: guest.every(([, item]) => !item.pending && !item.revision),
      absent: !(await openDraft(guestOwner, "absent")),
    };
  });
  assert.deepEqual(transfer, {
    offered: true,
    before: 0,
    imported: 2,
    fresh: true,
    again: false,
    other: true,
    originals: 2,
    localOnly: true,
    absent: true,
  });
  const rejected = await page.evaluate(async () => {
    window.fail = true;
    return window.read(false).then(
      () => false,
      () => true,
    );
  });
  assert.ok(rejected, "An aborted transaction must not return partial results");
  console.log(
    "Bounded device reads, ordering, legacy entries and abort handling passed",
  );
} finally {
  await browser.close();
}
