import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { postgresStore } from "../app/api/library/database.ts";

process.env.TMDB_READ_TOKEN = "fixture";
process.env.TMDB_REQUESTS_PER_SECOND = "20";
const pg = new PGlite();
await pg.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
await pg.exec(
  await readFile(
    "migrations/20261225134418_catalog_cache_and_request_limits.sql",
    "utf8",
  ),
);
const store = postgresStore({
  async query(sql, args) {
    const result = await pg.query(sql, args);
    return { rows: result.rows, rowCount: result.affectedRows };
  },
});
await pg.exec("CREATE TABLE users(name text primary key)");
await pg.exec(
  await readFile(
    "migrations/20261225135910_private_admin_usage_counters.sql",
    "utf8",
  ),
);
globalThis.catalogDB = store;
const hooks = registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === "../library/database")
      return {
        url: "data:text/javascript,export const database=async()=>globalThis.catalogDB",
        shortCircuit: true,
      };
    if (specifier.startsWith(".") && ctx.parentURL?.includes("/app/"))
      return next(specifier + ".ts", ctx);
    return next(specifier, ctx);
  },
});
const { createCatalog, ProviderError } =
  await import("../app/api/catalog/cache.ts");
const { GET } = await import("../app/api/catalog/route.ts");
const { loadGallery } = await import("../app/diary.ts");
hooks.deregister();
const events = [];
const log = console.info;
console.info = (message) => events.push(JSON.parse(message));
try {
  const clients = Array.from({ length: 5 }, () =>
    createCatalog(async () => store),
  );
  let count = 0;
  const lookup = () => {
    count++;
    return Promise.resolve("ok");
  };
  const same = await Promise.all(
    Array.from({ length: 200 }, (_, i) =>
      clients[i % 5]("tmdb", "search", "same", lookup),
    ),
  );
  assert(same.every((value) => value === "ok"));
  assert.equal(count, 1);
  // A failed refresh leaves a cooldown. Return stale data only within 24 hours.
  let cachedRow;
  const inspect = createCatalog(async () => ({
    async execute(statement) {
      const result = await store.execute(statement);
      cachedRow = result.rows[0];
      return result;
    },
  }));
  const now = Date.now();
  await pg.query("UPDATE catalog_cache SET expires=$1,lease_until=$2", [
    now - 23 * 3600000,
    now + 60000,
  ]);
  assert.equal(await inspect("tmdb", "search", "same", lookup), "ok");
  await pg.query("UPDATE catalog_cache SET expires=$1", [now - 24 * 3600000]);
  await assert.rejects(
    inspect("tmdb", "search", "same", lookup),
    /Recent provider failure/,
  );
  assert.equal(cachedRow.payload, null);
  assert.equal(count, 1);
  // Delay the first reservation after the DB has assigned the slot.
  // A late reservation must go back into the queue before dispatch.
  let reservations = 0;
  const delayed = createCatalog(async () => ({
    async execute(statement) {
      const result = await store.execute(statement);
      if (
        statement.sql.includes("INSERT INTO catalog_pacing") &&
        ++reservations === 1
      )
        await new Promise((resolve) => setTimeout(resolve, 150));
      return result;
    },
  }));
  await delayed("tmdb", "search", "delayed", async () => "ok");
  assert.equal(reservations, 2);
  const times = [];
  await Promise.all(
    Array.from({ length: 200 }, (_, i) =>
      clients[i % 5]("tmdb", "search", "unique" + i, async () => {
        times.push(Date.now());
        return i;
      }),
    ),
  );
  const elapsed = times.at(-1) - times[0];
  assert.equal(times.length, 200);
  assert(elapsed >= 9750, String(elapsed));
  const peak = Math.max(
    ...times.map((t) => times.filter((x) => x >= t && x < t + 1000).length),
  );
  assert(peak <= 20, String(peak));
  console.log({
    identicalSearches: 200,
    sharedCalls: count,
    uniqueSearches: times.length,
    elapsed,
    peak,
  });
  const requests = [];
  let fail = false;
  const movie = {
    id: 12,
    media_type: "movie",
    title: "Fixture",
    release_date: "2026-01-01",
    poster_path: "/a.jpg",
    backdrop_path: "/b.jpg",
  };
  globalThis.fetch = async (url) => {
    requests.push(url);
    if (url.includes("strem.io"))
      return Response.json({
        metas: [
          { id: "tt123", name: "Backup", type: "movie", releaseInfo: "2026" },
        ],
      });
    if (fail)
      return new Response(null, {
        status: 429,
        headers: { "retry-after": "20" },
      });
    if (url.includes("/images")) {
      const group = (kind) =>
        Array.from({ length: 240 }, (_, i) => ({
          file_path: `/${kind}-${i}.jpg`,
          iso_639_1: "en",
        }));
      return Response.json({
        posters: group("poster"),
        backdrops: group("still"),
        logos: group("logo"),
      });
    }
    if (url.includes("/search/")) return Response.json({ results: [movie] });
    return Response.json(movie);
  };
  const get = async (q) => {
    const res = await GET(
      new Request("https://filmstrip.test/api/catalog?" + q),
    );
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.equal((await get("q=Fixture"))[0].id, "12");
  await get("q=fixture");
  await get("id=12");
  assert.equal(requests.length, 2);
  assert(!requests.some((url) => url.includes("/images")));
  const picker = "id=12&gallery=1&postersOnly=1";
  const compact = await get(picker);
  const full = await get("id=12&gallery=1");
  assert.equal(full.posters.length, 240);
  assert.equal(full.stills.length, 240);
  assert.equal(full.logos.length, 240);
  assert.equal(full.languages[full.posters[0]], "en");
  assert.deepEqual(compact, { posters: full.posters.slice(0, 24) });
  assert.deepEqual(await get(picker), compact);
  assert.equal(requests.length, 3);
  console.log({
    galleryBytes: Buffer.byteLength(JSON.stringify(full)),
    pickerBytes: Buffer.byteLength(JSON.stringify(compact)),
  });
  let attempts = 0;
  await clients[0]("tmdb", "search", "retry", async () => {
    if (!attempts++) throw new ProviderError(429, "0");
    return true;
  });
  assert.equal(attempts, 2);
  fail = true;
  await pg.exec("UPDATE catalog_cache SET expires=expires-86400000");
  assert.equal((await get("q=fixture"))[0].title, "Fixture");
  assert.equal((await get("q=missing"))[0].title, "Backup");
  assert.equal(
    requests.filter((url) => url.includes("themoviedb.org")).length,
    4,
  );
  assert(events.some((e) => e.event === "failure" && e.value === 429));
  assert(!JSON.stringify(events).includes("fixture"));
  const totals = Object.fromEntries(
    (
      await pg.query(
        "SELECT metric,sum(total) AS total FROM admin_usage GROUP BY metric",
      )
    ).rows.map((r) => [r.metric, Number(r.total)]),
  );
  assert.equal(totals.live, 4);
  assert.equal(totals["429"], 1);
  assert.equal(totals.fallback, 1);
  assert.equal(totals.hit, 3);

  // Reopening the monthly picker reuses public posters, never watch artwork.
  const choices = { galleries: new Map(), matches: new WeakMap() };
  let opens = 0;
  globalThis.fetch = async (url) => {
    assert(url.endsWith("&postersOnly=1"));
    if (++opens === 1) return Response.json({}, { status: 503 });
    if (opens === 2) return Response.json({ posters: [] });
    return Response.json(compact);
  };
  const watch = { id: "12", type: "movie", posters: ["original"] };
  await assert.rejects(loadGallery(watch, choices));
  assert.deepEqual((await loadGallery(watch, choices)).posters, watch.posters);
  const [first, repeat] = await Promise.all([
    loadGallery(watch, choices),
    loadGallery({ ...watch, posters: ["repeat"] }, choices),
  ]);
  assert.deepEqual(first.posters, ["original", ...compact.posters]);
  assert.deepEqual(repeat.posters, ["repeat", ...compact.posters]);
  await loadGallery(watch, choices);
  assert.equal(opens, 3);
  await loadGallery({ ...watch, type: "tv" }, choices);
  assert.equal(opens, 4);

  // Official diary entries can lack a TMDB ID. Retry misses, then reuse
  // the match only for this watch, including its original poster order.
  const unknown = { ...watch, id: "", title: "Match", year: "2026" };
  const match = { ...unknown, id: "42", poster: "main", posters: ["main"] };
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    if (url.includes("?q=")) return Response.json(calls === 1 ? [] : [match]);
    return Response.json(url.includes("gallery=1") ? compact : match);
  };
  assert.equal(await loadGallery(unknown, choices), unknown);
  const [resolved, concurrent] = await Promise.all([
    loadGallery(unknown, choices),
    loadGallery(unknown, choices),
  ]);
  assert.deepEqual(concurrent, resolved);
  assert.deepEqual(resolved.posters, ["original", "main", ...compact.posters]);
  assert.deepEqual(await loadGallery(unknown, choices), resolved);
  assert.equal(calls, 4);
  await loadGallery({ ...unknown }, choices);
  assert.equal(calls, 6);
  console.log(
    "Cache, gallery, cooldown, retry, stale results, fallback and telemetry passed",
  );
} finally {
  console.info = log;
  await pg.close();
}
