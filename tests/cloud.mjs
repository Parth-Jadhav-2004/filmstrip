import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { base, call, cleanup, editor } from "./session.mjs";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
const button = (page, name) => page.getByRole("button", { name, exact: true });
const title = (page) =>
  page.getByRole("textbox", { name: "Title", exact: true });
try {
  const first = await browser.newPage();
  first.setDefaultTimeout(15000);
  await editor(first);
  await button(first, "Text").click();
  await title(first).fill("Cross-device draft");
  await first.locator(".saved").filter({ hasText: "Saved to cloud" }).waitFor();
  await button(first, "Projects").click();
  await first.getByLabel("Project name").fill("Named copy");
  await button(first, "Save copy").click();
  await first.getByRole("dialog").getByText("Saved to cloud").waitFor();
  await button(first, "Close").click();
  const second = await browser.newPage();
  second.setDefaultTimeout(15000);
  await second.context().addCookies(await first.context().cookies());
  await second.goto(base + "/library");
  await second.getByText("Named copy", { exact: true }).waitFor();
  await second.getByText("Cross-device draft", { exact: true }).click();
  await button(second, "Text").click();
  assert.equal(await title(second).inputValue(), "Cross-device draft");
  await title(second).fill("Edited elsewhere");
  await second
    .locator(".saved")
    .filter({ hasText: "Saved to cloud" })
    .waitFor();
  await title(first).fill("Stale edit");
  await first.getByText(/The cloud copy changed/).waitFor();
  const result = await call(first, { action: "list" });
  assert.equal(result.drafts[0].name, "Edited elsewhere");
  assert.equal(result.projects[0].name, "Named copy");
  await second.context().setOffline(true);
  await title(second).fill("Offline edit");
  await second.getByText(/Cloud sync will retry/).waitFor();
  await second.context().setOffline(false);
  await second
    .locator(".saved")
    .filter({ hasText: "Saved to cloud" })
    .waitFor();
  const [synced] = (await call(second, { action: "list" })).drafts;
  assert.equal(synced.name, "Offline edit");

  // A direct reopen revalidates the revision without rewriting the draft.
  await second.addInitScript(() => {
    window.draftWrites = 0;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (String(key).includes(":draft:")) window.draftWrites++;
      return put.apply(this, arguments);
    };
  });
  const [response] = await Promise.all([
    second.waitForResponse(
      (r) =>
        r.url() === base + "/api/library" &&
        r.request().postDataJSON()?.action === "pull",
    ),
    second.reload(),
  ]);
  assert.equal(response.request().postDataJSON().ifRevision, synced.modified);
  assert.deepEqual(await response.json(), {
    unchanged: true,
    revision: synced.modified,
  });
  await button(second, "Text").click();
  assert.equal(await title(second).inputValue(), "Offline edit");
  assert.equal(await second.evaluate(() => window.draftWrites), 0);
  console.log(
    "Cloud draft restore, named copies, stale-write protection and reconnect passed",
  );
} finally {
  await browser.close();
  await cleanup();
}
