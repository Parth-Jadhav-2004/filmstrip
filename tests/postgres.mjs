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
  const pool = {
    async query(sql, args) {
      const result = await db.query(sql, args);
      return { rows: result.rows, rowCount: result.affectedRows };
    },
    async connect() {
      return this;
    },
    release() {},
  };
  globalThis.filmstripTestDatabase = postgresStore(pool);
  const hooks = registerHooks({
    resolve(specifier, ctx, next) {
      if (specifier === "next/server") return next("next/server.js", ctx);
      if (
        (specifier === "./database" || specifier === "../library/database") &&
        ctx.parentURL?.includes("/app/api/")
      )
        return {
          url: "data:text/javascript,export const hosted=true,database=async()=>globalThis.filmstripTestDatabase",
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
  const { testArchive } = await import("./archive.mjs");
  hooks.deregister();
  authHooks.deregister();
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
    project: { films: [1, 2, 3, 4], style: {} },
  };
  await call({ action: "push", id: "one", item });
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
