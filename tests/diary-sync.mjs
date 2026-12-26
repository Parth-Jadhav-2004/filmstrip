// Run with node tests/diary-sync.mjs. Compare the same batch with and without
// the production index in disposable databases. Timings are informational.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";

delete process.env.AMPLIFY_BACKEND_URL;
delete process.env.AMPLIFY_BACKEND_BRANCH_ARN;
process.env.TURSO_DATABASE_URL = "file::memory:";
const { connect, postgresStore } =
  await import("../app/api/library/database.ts");
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (name === "../library/database")
      return {
        url: "data:text/javascript,export const database=async()=>globalThis.syncDb",
        shortCircuit: true,
      };
    if (
      name.startsWith(".") &&
      ctx.parentURL?.includes("/app/") &&
      !name.endsWith(".ts")
    )
      return next(name + ".ts", ctx);
    return next(name, ctx);
  },
});
const { syncBatch } = await import("../app/api/diary/archive.ts");
hooks.deregister();

const feed = () =>
  new Response(
    "<rss><channel><item><link>watch</link><letterboxd:filmTitle>Film</letterboxd:filmTitle><letterboxd:watchedDate>2026-01-01</letterboxd:watchedDate></item></channel></rss>",
  );

async function checkSync(engine, db, createIndex) {
  const query = (sql, args = []) => db.execute({ sql, args });
  const statements = [];
  // PGlite has one connection. Keep concurrent feed requests but serialize
  // transactions so one profile's COMMIT cannot commit another profile's work.
  let writes = Promise.resolve();
  globalThis.syncDb = {
    execute(statement) {
      statements.push(statement);
      return db.execute(statement);
    },
    batch(batch) {
      statements.push(...batch);
      writes = writes.then(() => db.batch(batch));
      return writes;
    },
  };

  const handles = ["", "Aa", "bb", "CC", "dd", "DD", "ee"];
  for (const [i, handle] of handles.entries()) {
    await query("INSERT INTO users VALUES (?,'','')", [String(i)]);
    await query("INSERT INTO diary_profiles VALUES (?,?)", [String(i), handle]);
  }
  const requested = [];
  globalThis.fetch = async (url) => {
    const user = new URL(url).pathname.split("/")[1];
    requested.push(user);
    if (user === "aa") {
      await sleep(30);
      assert.equal(requested.length, 4, "Slow feed blocked the other requests");
    }
    return user === "bb" ? new Response(null, { status: 503 }) : feed();
  };
  const first = await syncBatch("");
  assert.deepEqual(first, { processed: 4, failed: 1, next: "dd" });
  assert.deepEqual(requested, ["aa", "bb", "cc", "dd"]);
  assert.deepEqual(await syncBatch(first.next), {
    processed: 1,
    failed: 0,
    next: null,
  });
  assert.equal(requested.at(-1), "ee");
  for (const table of ["diary_sync", "diary_entries"]) {
    const { rows } = await query(
      "SELECT owner,handle FROM " + table + " ORDER BY owner",
    );
    assert.deepEqual(
      rows.map((r) => [r.owner, r.handle]),
      [
        ["1", "aa"],
        ["3", "cc"],
        ["4", "dd"],
        ["5", "dd"],
        ["6", "ee"],
      ],
    );
  }
  globalThis.fetch = async () => feed();
  assert.deepEqual(await syncBatch(""), {
    processed: 1,
    failed: 0,
    next: null,
  });
  assert.deepEqual(await syncBatch(""), {
    processed: 0,
    failed: 0,
    next: null,
  });

  for (const size of [100, 50000]) {
    for (const table of [
      "diary_entries",
      "diary_sync",
      "diary_profiles",
      "users",
    ])
      await query("DELETE FROM " + table);
    await query("DROP INDEX diary_handle");
    await query(`WITH RECURSIVE seq(i) AS (
      SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i < ${size}
    ) INSERT INTO users SELECT 'usr'||i,'','' FROM seq`);
    await query("INSERT INTO diary_profiles SELECT name,name FROM users");
    for (const indexed of [false, true]) {
      if (indexed) await query(createIndex);
      await query("ANALYZE diary_profiles");
      await query("DELETE FROM diary_entries");
      await query("DELETE FROM diary_sync");
      const times = [];
      for (let i = -3; i < 5; i++) {
        statements.length = 0;
        const start = performance.now();
        const result = await syncBatch("");
        const elapsed = performance.now() - start;
        assert.equal(result.processed, 4);
        assert.equal(result.failed, 0);
        if (i >= 0) times.push(elapsed);
      }
      console.log({
        engine,
        size,
        indexed,
        medianMs: times.sort((a, b) => a - b)[2].toFixed(2),
      });
    }
  }

  const firstPage = statements.slice(0, 3);
  statements.length = 0;
  assert.deepEqual(await syncBatch("usr49000"), {
    processed: 4,
    failed: 0,
    next: "usr49004",
  });
  // Inspect actual SQL for both cursors, archive upsert and completion upsert.
  const explain = engine === "SQLite" ? "EXPLAIN QUERY PLAN " : "EXPLAIN ";
  assert.equal(statements.length, 9);
  for (const { sql, args } of [...firstPage, statements[0]]) {
    const { rows } = await query(explain + sql, args);
    const plan = rows.map((r) => r.detail ?? r["QUERY PLAN"]).join("\n");
    assert.match(plan, /\bdiary_handle\b/);
    assert.doesNotMatch(plan, /TEMP B-TREE|\bSort\b/);
  }
}

const sqlite = await connect();
const index = await sqlite.execute({
  sql: "SELECT sql FROM sqlite_master WHERE type='index' AND name='diary_handle'",
  args: [],
});
await checkSync("SQLite", sqlite, index.rows[0].sql);

const pg = new PGlite();
try {
  await pg.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
  for (const migration of [
    "20261225070148_create_filmstrip_library",
    "20261225073722_archive_daily_diary_entries",
  ])
    await pg.exec(await readFile("migrations/" + migration + ".sql", "utf8"));
  const createIndex = await readFile(
    "migrations/20261226045215_diary_handle.sql",
    "utf8",
  );
  await pg.exec(createIndex);
  const store = postgresStore({
    async connect() {
      return this;
    },
    release() {},
    query: (sql, args) => pg.query(sql, args),
  });
  await checkSync("PGlite", store, createIndex);
} finally {
  await pg.close();
}
