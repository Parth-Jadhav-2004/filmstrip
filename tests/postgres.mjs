import { authHooks, identity } from "./identity.mjs";
import { profile, preferences } from "./session.mjs";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { NextRequest } from "next/server.js";
import { postgresStore } from "../app/api/library/database.ts";

// Substitute the network transport only. Exercise the real route SQL against Postgres.
const db = new PGlite();
try {
  await db.exec("CREATE ROLE anon;CREATE ROLE authenticated;");
  await db.exec(
    await readFile(
      "migrations/20261225070148_create_filmstrip_library.sql",
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      "migrations/20261225073722_archive_daily_diary_entries.sql",
      "utf8",
    ),
  );
  await db.exec(
    await readFile("migrations/20261225090000_studio_accounts.sql", "utf8"),
  );
  await db.exec(
    await readFile("migrations/20261225120000_clerk_identities.sql", "utf8"),
  );
  let queries = 0;
  const pool = {
    async query(sql, args) {
      queries++;
      const result = await db.query(sql, args);
      return { rows: result.rows, rowCount: result.affectedRows };
    },
    async connect() {
      return this;
    },
    release() {},
  };
  await db.exec(
    await readFile(
      "migrations/20261225135910_private_admin_usage_counters.sql",
      "utf8",
    ),
  );
  globalThis.filmstripTestDatabase = postgresStore(pool);
  const hooks = registerHooks({
    resolve(specifier, ctx, next) {
      if (specifier === "next/server") return next("next/server.js", ctx);
      if (
        (specifier === "./database" || specifier === "../library/database") &&
        ctx.parentURL?.includes("/app/api/")
      )
        return {
          url: "data:text/javascript,export const hosted=true,amplify=true,database=async()=>globalThis.filmstripTestDatabase",
          shortCircuit: true,
        };
      if (
        specifier.startsWith(".") &&
        ctx.parentURL?.includes("/app/") &&
        !specifier.endsWith(".ts")
      )
        return next(specifier + ".ts", ctx);
      return next(specifier, ctx);
    },
  });
  const { POST, GET } = await import("../app/api/library/route.ts");
  const { recentProjects } = await import("../app/api/library/projects.ts");
  const { GET: admin } = await import("../app/api/admin/route.ts");
  const { report } = await import("../app/api/admin/report.ts");
  const { periods, track, recordSync } =
    await import("../app/api/admin/usage.ts");
  const { metric } = await import("../app/api/catalog/cache.ts");
  const { testArchive } = await import("./archive.mjs");
  hooks.deregister();
  authHooks.deregister();
  const empty = (await report(false)).summary;
  assert.equal(empty.registered, 0);
  assert.equal(empty.sync.linked, 0);
  assert.equal(empty.sync.latest, 0);
  const origin = "http://localhost:3077",
    url = origin + "/api/library";
  async function call(data, status = 200) {
    const options = {
      headers: {
        origin,
        host: new URL(origin).host,
        "content-type": "application/json",
      },
      ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
    };
    const response = await (data ? POST : GET)(new NextRequest(url, options));
    assert.equal(response.status, status, data?.action);
    return response.json();
  }
  await call(undefined, 401);
  await call({ action: "register" }, 401);
  await call({ action: "skipSetup" }, 401);
  // Reusing a legacy username cannot grant access to that user's projects.
  await db.exec(
    "INSERT INTO users VALUES ('sample','salt',decode('01','hex')); INSERT INTO studio_accounts(owner,step) VALUES ('sample',4); INSERT INTO diary_profiles VALUES ('sample',''); INSERT INTO projects VALUES ('sample','old','Legacy','{}',1)",
  );
  identity.signIn();
  await call(undefined, 403);
  await call(profile);
  await call({ action: "letterboxd", letterboxd: "@filmjournal" });
  await call(preferences);
  await call({ action: "preview" });
  for (const action of ["forgot", "verify", "resend", "reset"])
    await call({ action }, 400);
  assert.equal((await call()).letterboxd, "filmjournal");
  await call({ action: "register" }, 400);
  assert.deepEqual((await call()).projects, []);
  assert.equal((await call()).letterboxd, "filmjournal");
  await call({ action: "letterboxd", letterboxd: "cinema" });
  const item = {
    id: "one",
    name: "September",
    project: {
      films: [
        { still: "https://image.tmdb.org/t/p/w1280/scene.jpg" },
        {},
        {},
        {},
      ],
      style: {},
    },
  };
  const copy = await call({ action: "push", id: "one", item });
  const draft = { action: "push", id: "one", draft: true, item };
  const original = await call(draft);
  const pull = {
    action: "pull",
    id: "one",
    draft: true,
    withRevision: true,
    ifRevision: original.modified,
  };
  assert.deepEqual(await call(pull), {
    unchanged: true,
    revision: original.modified,
  });
  await call({ ...pull, owner: "another" }, 403);
  for (const ifRevision of [undefined, String(original.modified), 0, 1.5])
    assert.deepEqual(await call({ ...pull, ifRevision }), {
      item,
      revision: original.modified,
    });
  assert.deepEqual(await call({ ...pull, withRevision: false }), item);
  assert.deepEqual(
    await call({ ...pull, draft: false, ifRevision: copy.modified }),
    { item, revision: copy.modified },
  );
  assert.equal((await call()).drafts.length, 1);
  assert.equal((await call()).projects.length, 1);
  const copies = await call({ action: "list", copiesOnly: true });
  assert.deepEqual(copies.projects, (await call()).projects);
  assert.deepEqual(copies.drafts, []);
  const recent = await recentProjects("clerk/user_sample");
  assert.deepEqual(recent.drafts, (await call()).drafts);
  assert.deepEqual(recent.projects, (await call()).projects);
  assert.equal(recent.partial, false);
  const preview = { action: "previews", draft: true, ids: ["one"] };
  assert.deepEqual(await call(preview), [
    {
      id: "one",
      modified: original.modified,
      thumb:
        "/api/image?src=" +
        encodeURIComponent("https://image.tmdb.org/t/p/w300/scene.jpg"),
    },
  ]);
  await call({ ...preview, ids: Array(25).fill("one") }, 400);
  await call({ ...preview, ids: ["draft:one"] }, 400);
  await call({ ...preview, owner: "another" }, 403);
  const thumb = "data:image/jpeg;base64,AAAA";
  const saved = await call({
    action: "push",
    id: "two",
    item: { ...item, id: "two", thumb },
  });
  assert.deepEqual(await call({ ...preview, draft: false, ids: ["two"] }), [
    { id: "two", modified: saved.modified, thumb },
  ]);
  assert.deepEqual(await call({ ...preview, ids: ["two"] }), []);
  await call({ action: "remove", id: "two", modified: saved.modified });
  await call(draft, 409);
  const edited = await call({ ...draft, modified: original.modified });
  assert.deepEqual(await call(pull), { item, revision: edited.modified });
  await call({ ...draft, modified: original.modified }, 409);
  await call({ ...draft, action: "remove", modified: edited.modified });
  await call({ ...pull, ifRevision: edited.modified }, 404);
  await call({ ...draft, modified: edited.modified }, 409);
  await call({ ...draft, owner: "another" }, 403);
  identity.signOut();
  await call({ action: "pull", id: "one" }, 401);
  identity.signIn("user_imported", "renamed", "filmstrip:sample");
  assert.equal((await call()).projects[0].id, "old");
  await call({ action: "pull", id: "one" }, 404);
  identity.signIn("user_conflict", "conflict", "filmstrip:sample");
  await call(undefined, 503);
  identity.signIn("user_missing", "missing", "filmstrip:missing");
  await call(undefined, 503);
  identity.signIn("user_sample", "changed");
  assert.equal((await call()).letterboxd, "cinema");
  assert.deepEqual(await call({ action: "pull", id: "one" }), item);
  const [record] = (await call()).projects;
  await call({ action: "remove", ...record });
  assert.deepEqual((await call()).projects, []);
  await testArchive(globalThis.filmstripTestDatabase, call, identity);
  identity.signIn("user_returning", "returning");
  await call(profile);
  await call({ action: "letterboxd", letterboxd: "filmfan" });
  await call({ action: "skipSetup", owner: "sample" }, 403);
  await call({ action: "skipSetup" });
  const returning = await call();
  assert.equal(returning.name, profile.display);
  assert.equal(returning.letterboxd, "filmfan");
  const request = new Request("https://filmstrip.test/api/admin");
  delete process.env.FILMSTRIP_ADMIN_ID;
  assert.equal((await admin(request)).status, 404);
  process.env.FILMSTRIP_ADMIN_ID = "user_sample";
  assert.equal((await admin(request)).status, 404);
  identity.signOut();
  assert.equal((await admin(request)).status, 404);
  identity.signIn("user_sample");
  const dates = periods(Date.parse("2027-01-01T00:01:00+05:30"));
  assert.equal(dates.today, dates.month);
  assert.equal(dates.week, Date.parse("2026-12-28T00:00:00+05:30"));
  await track(async () => {
    metric("request", "tmdb", "search");
    metric("failure", "tmdb", "search", 429);
    metric("fallback", "cinemeta", "search");
    metric("request", "cinemeta", "search");
    metric("hit", "tmdb", "details");
  });
  await recordSync(2);
  queries = 0;
  const response = await admin(request);
  assert.equal(queries, 3);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const { summary } = await response.json();
  assert.equal(summary.week.requests, 1);
  assert.equal(summary.today.throttled, 1);
  assert.equal(summary.today.hit, 1);
  assert.equal(summary.month.fallback, 1);
  assert.equal(summary.sync.failed, 2);
  assert(
    summary.bytes > 0 &&
      summary.active > 0 &&
      summary.registered >= summary.active,
  );
  assert(!JSON.stringify(summary).includes("user_sample"));
  queries = 0;
  const quick = await admin(new Request(request.url + "?live=1"));
  assert.equal(queries, 1);
  assert.equal((await quick.json()).summary, undefined);
  // At IST midnight a daily total and a completed second share a bucket.
  const midnight = Date.parse("2099-01-01T00:00:00+05:30");
  const end = midnight + 30000;
  await db.query(
    `INSERT INTO admin_usage(bucket,metric,total) VALUES
      ($1,'live',9), ($2,'live',1), ($3,'live',2), ($3,'search',7),
      ($4,'live',3), ($5,'live',9)`,
    [end - 61000, end - 60000, midnight, end - 1000, end],
  );
  const clock = Date.now;
  try {
    Date.now = () => end + 500;
    const full = await report(false);
    assert.deepEqual(full.live, (await report(true)).live);
    const expected = Array(60).fill(0);
    expected[0] = 1;
    expected[30] = 2;
    expected[59] = 3;
    assert.deepEqual(full.live.series, expected);
    assert.equal(full.summary.today.requests, 7);
  } finally {
    Date.now = clock;
  }
  for (const role of ["authenticated", "anon"]) {
    await db.exec("SET ROLE " + role);
    for (const table of ["admin_usage", "admin_activity", "admin_sync"])
      await assert.rejects(
        db.query("SELECT * FROM " + table),
        /permission denied/,
      );
    await db.exec("RESET ROLE");
  }
  await db.exec("SET ROLE anon");
  await assert.rejects(
    db.query("SELECT * FROM diary_entries"),
    /permission denied/,
  );
  await assert.rejects(
    db.query("SELECT * FROM diary_sync"),
    /permission denied/,
  );
  await assert.rejects(
    db.query("SELECT * FROM studio_accounts"),
    /permission denied/,
  );
  await assert.rejects(
    db.query("SELECT * FROM clerk_identities"),
    /permission denied/,
  );
  await assert.rejects(db.query("SELECT * FROM users"), /permission denied/);
  console.log(
    "Postgres migration, private tables, profile, account sessions and project storage passed",
  );
} finally {
  await db.close();
  delete globalThis.filmstripTestDatabase;
}
