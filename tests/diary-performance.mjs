import { PGlite } from "@electric-sql/pglite";
import { registerHooks } from "node:module";
import { postgresStore } from "../app/api/library/database.ts";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (
      name.startsWith(".") &&
      ctx.parentURL?.includes("/app/") &&
      !name.endsWith(".ts")
    )
      return next(name + ".ts", ctx);
    return next(name, ctx);
  },
});
const { saveDiary } = await import("../app/api/diary/archive.ts");
hooks.deregister();
const db = new PGlite();
try {
  await db.exec("CREATE ROLE anon;CREATE ROLE authenticated;");
  for (const migration of [
    "20261225070148_create_filmstrip_library",
    "20261225073722_archive_daily_diary_entries",
  ])
    await db.exec(await readFile("migrations/" + migration + ".sql", "utf8"));
  await db.exec(
    "INSERT INTO users VALUES ('test','',''); INSERT INTO diary_profiles(owner,handle) VALUES ('test','cinema')",
  );
  const calls = [];
  const store = postgresStore({
    async connect() {
      return this;
    },
    release() {},
    async query(sql, args) {
      calls.push(sql.match(/INSERT INTO (\w+)/)?.[1] ?? sql);
      return db.query(sql, args);
    },
  });
  const films = Array.from({ length: 50 }, (_, i) => ({
    title: "Film " + i,
    year: "2026",
    date: "2026-11-01",
    link: "entry-" + i,
    rating: 4,
    review: "",
  }));
  const samples = [];
  for (let trial = 0; trial < 12; trial++) {
    await db.exec("DELETE FROM diary_entries");
    calls.length = 0;
    const start = performance.now();
    await saveDiary(store, "Cinema", films, "test");
    const elapsed = performance.now() - start;
    if (trial >= 3) samples.push(elapsed);
    assert.equal(
      (await db.query("SELECT * FROM diary_entries")).rows.length,
      50,
    );
  }
  assert.deepEqual(calls, ["diary_entries"]);
  console.log({
    statements: calls.length,
    medianMs: samples.sort((a, b) => a - b)[4].toFixed(2),
  });
  const large = Array.from({ length: 401 }, (_, i) => ({
    ...films[0],
    link: "batch-" + i,
  }));
  calls.length = 0;
  await saveDiary(store, "Cinema", large, "test");
  assert.deepEqual(calls, [
    "BEGIN",
    "diary_entries",
    "diary_entries",
    "diary_entries",
    "COMMIT",
  ]);
  assert.equal(
    (await db.query("SELECT * FROM diary_entries")).rows.length,
    451,
  );
  calls.length = 0;
  await saveDiary(store, "Cinema", [], "test");
  assert.deepEqual(calls, []);
  await saveDiary(store, "Cinema", []);
  assert.deepEqual(calls, ["diary_sync"]);
  calls.length = 0;
  await saveDiary(store, "Cinema", films);
  assert.deepEqual(calls, ["BEGIN", "diary_entries", "diary_sync", "COMMIT"]);
} finally {
  await db.close();
}
