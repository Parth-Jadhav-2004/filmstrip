// Run with node tests/artwork-readiness.mjs. Mount only the canvas so that
// the editor's independent thumbnail requests cannot mask an extra decode.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { chromium } from "playwright-core";

const bundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import Poster from "./app/Poster";
      import { start, demo } from "./app/model";
      import { compose, defaults } from "./app/profile";
      const root = createRoot(document.querySelector("main"));
      const stageRef = { current: null };
      window.render = ({template, film, grid, member, style}) => {
        window.note = null;
        const films = grid
          ? demo.posters.slice(0, 4).map(poster => ({...demo, poster}))
          : [{...demo, ...film}];
        const project = member
          ? compose({...defaults("studio"), ...member}, films[0], template)
          : {...start, grid, films, style: {...start.style, template, ...style}};
        if (grid) Object.assign(project, {grid, films});
        root.render(<Poster project={project} stageRef={stageRef}
          change={() => {}} onState={note => window.note = note} />);
      };
    `,
  },
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  bundle: true,
  write: false,
}).outputFiles[0].text;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const requests = [];
  const poster = Promise.withResolvers();
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({ contentType: "text/html", body: "<main></main>" });
    requests.push(path);
    if (path === "/broken.jpg") return route.abort("connectionreset");
    if (path === "/film/p0.jpg") await poster.promise;
    return route.fulfill({ path: "public" + path });
  });
  await page.goto("https://artwork.test/");
  await page.addScriptTag({ content: bundle });
  const render = (template, film, grid = false) =>
    page.evaluate((props) => window.render(props), { template, film, grid });
  async function ready(warning = "") {
    await page.waitForFunction(
      () => window.note != null && !window.note.startsWith("Loading"),
    );
    assert.equal(await page.evaluate(() => window.note), warning);
    return page.evaluate(() =>
      window.Konva.stages[0]
        .find("Image")
        .filter((node) => node.image().src)
        .map((node) => new URL(node.image().src).pathname),
    );
  }

  await render("Cinema");
  assert.ok((await ready()).includes("/film/b0.jpg"));
  assert.ok(!requests.includes("/film/p0.jpg"));
  await Promise.all([page.waitForRequest("**/film/p0.jpg"), render("Classic")]);
  await page.waitForFunction(() => window.note?.startsWith("Loading"));
  await render("Cinema");
  assert.ok(!(await ready()).includes("/film/p0.jpg"));
  await render("Classic");
  await page.waitForFunction(() => window.note?.startsWith("Loading"));
  poster.resolve();
  assert.ok((await ready()).includes("/film/p0.jpg"));
  await render("Cinema");
  await ready();
  await render("Classic");
  assert.ok((await ready()).includes("/film/p0.jpg"));
  assert.equal(requests.filter((path) => path === "/film/p0.jpg").length, 1);

  const warning = "Image unavailable. Choose another image.";
  await render("Cinema", { still: "/broken.jpg", poster: "/film/p1.jpg" });
  assert.ok((await ready(warning)).includes("/film/p1.jpg"));
  await render("Cinema", { still: "/broken.jpg", poster: "/film/p2.jpg" });
  assert.ok((await ready(warning)).includes("/film/p2.jpg"));
  await render("Cinema", { still: "/broken.jpg", poster: "/broken.jpg" });
  await ready(warning);
  await render("Cinema", { still: "", poster: "/film/p2.jpg" });
  assert.ok((await ready()).includes("/film/p2.jpg"));
  await render("Classic", { poster: "/broken.jpg" });
  await ready(warning);
  await render("Cinema", { poster: "/broken.jpg" });
  await ready();
  await render("Premiere", { logo: "/broken.jpg" });
  await ready();
  assert.ok(
    await page.evaluate(() => !!window.Konva.stages[0].findOne("#title")),
  );
  await render("Cinema", { logo: "/film/blade-runner-2049.png" });
  assert.ok((await ready()).includes("/film/blade-runner-2049.png"));
  await render("Cinema", { logo: "/film/p0.jpg" });
  assert.ok((await ready()).includes("/film/p0.jpg"));
  await render("Cinema", {}, true);
  assert.equal(
    (await ready()).filter((path) => path.startsWith("/film/p")).length,
    4,
  );
  async function username(props) {
    await page.evaluate((props) => window.render(props), props);
    await ready();
    return page.evaluate(() =>
      window.Konva.stages[0].findOne("#credit").findOne("Text").text(),
    );
  }
  const member = { handle: "diary_name", credit: "@studio" };
  assert.equal(await username({ template: "Premiere", member }), "@diary_name");
  assert.equal(
    await username({ template: "Cinema", grid: true, member }),
    "@diary_name",
  );
  assert.equal(
    await username({ template: "Cinema", member: { handle: "" } }),
    "@studio",
  );
  // Existing designs retain their saved username and original layout.
  assert.equal(
    await username({ template: "Premiere", film: { user: "@custom" } }),
    "letterboxd.com/custom",
  );
  assert.equal(
    await username({ template: "Cinema", film: { user: "@custom" } }),
    "@custom",
  );
  async function layout(template, size, overrides = {}) {
    const film = {
      user: "@moviebuff",
      date: "2026-09-29",
      liked: true,
      rewatch: true,
      review: "Gorgeous movie.",
    };
    await page.evaluate((props) => window.render(props), {
      template,
      film,
      style: { size, ...overrides },
    });
    await ready();
    return page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const bounds = (id) =>
        stage.findOne(id)?.getClientRect({
          skipShadow: true,
          skipStroke: true,
        });
      return {
        width: stage.width(),
        height: stage.height(),
        poster: bounds("#poster"),
        title: bounds("#title"),
        username: bounds("#credit"),
      };
    });
  }
  const { poster: frame, title } = await layout("Polaroid", "Story");
  assert(frame.y + frame.height + 15 <= title.y, "Polaroid frame crowds title");
  const ticket = await layout("Ticket", "Story");
  assert(
    ticket.username.x > ticket.width * 0.433,
    "Username crosses ticket divider",
  );
  for (const size of ["Portrait", "Wide", "Square"]) {
    const { username, height } = await layout("Festival", size);
    assert(
      username.y + username.height < height - 39,
      size + " username overlaps border",
    );
  }
  const parts = { credit: { x: 12, y: -6 } };
  const moved = await layout("Ticket", "Story", { parts });
  assert.equal(moved.username.x, ticket.username.x + 12);
  const saved = await layout("Ticket", "Story", {
    parts,
    layoutVersion: undefined,
  });
  assert.equal(
    saved.username.x,
    12,
    "Saved designs retain their original offsets",
  );
  console.log(
    "Artwork readiness, layout switches, fallback, logos and grid passed",
  );
} finally {
  await browser.close();
}
