// node tests/diary-recap.mjs (set CHROME_PATH if using a local Chromium).
// Bundle just the production client component. No server or account required.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { Source } from "./app/Source";
      const pick = (films, label) => window.picked = { films, label };
      createRoot(document.querySelector("main")).render(
        <Source diary handle="" close={() => {}} pick={pick} />
      );
    `,
  },
  bundle: true,
  write: false,
  minify: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
const errors = [];
async function open(timezoneId) {
  const page = await browser.newPage({ timezoneId });
  page.on("pageerror", (error) => errors.push(error));
  await page.route("**/*", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ contentType: "text/html", body: "<main></main>" })
      : route.abort(),
  );
  await page.goto("https://recap.test/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.locator("input[type=file]").waitFor({ state: "attached" });
  await page.evaluate(() => {
    const iso = Date.prototype.toISOString;
    window.conversions = 0;
    Date.prototype.toISOString = function () {
      window.conversions++;
      return iso.call(this);
    };
  });
  return page;
}
async function upload(page, rows) {
  await page.locator("input[type=file]").setInputFiles({
    name: "diary.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name,Year,Watched Date,Rating\n" + rows.join("\n")),
  });
}

async function checkRecap(zone) {
  const page = await open(zone);
  const titles = () => page.locator(".results b").allTextContents();
  async function choose(control, name) {
    await page.getByRole("combobox", { name: control }).click();
    await page.getByRole("option", { name, exact: true }).click();
  }
  // An unsorted feed keeps its menu order. Replacing it resets the filter.
  await page.route("**/api/diary?*", (route) =>
    route.fulfill({
      json: [
        { title: "Older", date: "2021-10-03" },
        { title: "Newer", date: "2022-02-01" },
      ],
    }),
  );
  await page.getByRole("textbox").fill("sample");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.locator(".results b").first().waitFor();
  assert.deepEqual(await titles(), ["Newer", "Older"]);
  await page.getByRole("combobox", { name: "Recap period" }).click();
  const options = page.getByRole("option");
  assert.equal(await options.nth(1).textContent(), "2021");
  await page.getByRole("option", { name: "2021", exact: true }).click();
  assert.deepEqual(await titles(), ["Older"]);
  await page.evaluate(() => (window.conversions = 0));
  await upload(page, [
    "A,2020,2024-12-30,5",
    "B,2021,2025-01-05,5",
    "a,2020,2025-01-05,2",
    "A,1990,2025-01-01,4",
    "C,2020,2024-12-29,",
    "D,2020,0000-00-00,3",
    "E,2020,,1",
  ]);
  await page.locator(".results b").nth(6).waitFor();
  assert.deepEqual(await titles(), ["B", "a", "A", "A", "C", "D", "E"]);
  await page.getByRole("combobox", { name: "Recap period" }).click();
  await options.first().waitFor();
  assert.deepEqual(await options.allTextContents(), [
    "All dates",
    "2025",
    "2025-01",
    "Week of 2024-12-30",
    "2024",
    "2024-12",
    "Week of 2024-12-23",
  ]);
  await options.getByText("Week of 2024-12-30").click();
  assert.deepEqual(await titles(), ["B", "a", "A", "A"]);
  await choose("Recap order", "Highest rated");
  assert.deepEqual(await titles(), ["B", "A", "A"]);
  assert.match(
    await page.locator(".results small").nth(1).textContent(),
    /2024-12-30/,
  );
  await choose("Recap period", "2025-01");
  assert.deepEqual(await titles(), ["B", "A", "a"]);
  await choose("Recap period", "2024");
  assert.deepEqual(await titles(), ["A"]);
  await choose("Recap period", "All dates");
  await choose("Recap order", "Most watched");
  assert.deepEqual(await titles(), ["a", "B", "A", "C", "D", "E"]);
  assert.equal(await page.evaluate(() => window.conversions), 4);
  await page.getByRole("button", { name: "Use top four" }).click();
  await page.waitForFunction(() => window.picked);
  const { films, label } = await page.evaluate(() => window.picked);
  assert.equal(label, "Most watched");
  assert.deepEqual(
    films.map((f) => [f.title, f.year, f.views, f.rating]),
    [
      ["a", "2020", 2, 2],
      ["B", "2021", 1, 5],
      ["A", "1990", 1, 4],
      ["C", "2020", 1, 0],
    ],
  );
  await page.close();
}

async function benchmark() {
  const page = await open("UTC");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  const dates = Array.from({ length: 7300 }, (_, i) =>
    new Date(Date.UTC(2025, 0, -i)).toISOString().slice(0, 10),
  );
  const rows = Array.from(
    { length: 50000 },
    (_, i) => `Movie ${i % 4392},2022,${dates[i % dates.length]},4`,
  );
  await page.evaluate(() => {
    document.addEventListener(
      "change",
      () => (window.start = performance.now()),
      true,
    );
  });
  await upload(page, rows);
  await page.waitForFunction(() => document.querySelector(".results b"));
  const importMs = await page.evaluate(() =>
    Math.round(performance.now() - window.start),
  );
  const initialDates = await page.evaluate(() => window.conversions);
  const timings = await page.evaluate(async () => {
    window.conversions = 0;
    async function click(button) {
      const start = performance.now();
      button.click();
      await Promise.resolve();
      return Math.round(performance.now() - start);
    }
    const moreMs = [];
    for (let i = 1; i <= 4; i++) {
      moreMs.push(
        await click(document.querySelector(".results button:last-child")),
      );
      if (document.querySelectorAll(".results b").length !== 50 * (i + 1))
        throw Error("Unexpected page size");
    }
    const selectMs = await click(document.querySelector(".results button"));
    return { moreMs, selectMs, repeatedDates: window.conversions };
  });
  console.log({ importMs, initialDates, ...timings });
  assert.equal(initialDates, dates.length);
  assert.equal(timings.repeatedDates, 0);
  assert.match(await page.locator(".status").textContent(), /Loading artwork/);
  await page.waitForFunction(() => window.picked);
  assert.equal(
    await page.evaluate(() => window.picked.films[0].title),
    "Movie 0",
  );
  await page.close();
}

try {
  await checkRecap("America/Los_Angeles");
  await checkRecap("Pacific/Kiritimati");
  await benchmark();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
