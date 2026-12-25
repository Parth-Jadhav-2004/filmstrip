import { authHooks, identity } from "./identity.mjs";
import { profile, preferences } from "./session.mjs";
import { NextRequest } from "next/server.js";
import { registerHooks } from "node:module";
import assert from "node:assert/strict";
process.env.TURSO_DATABASE_URL = "file::memory:";
for (const variable of [
  "AMPLIFY_BACKEND_URL",
  "AMPLIFY_BACKEND_BRANCH_ARN",
  "LETTERBOXD_CLIENT_ID",
  "LETTERBOXD_CLIENT_SECRET",
])
  delete process.env[variable];
const hooks = registerHooks({
  resolve(s, c, next) {
    if (s === "next/server") return next("next/server.js", c);
    if (
      s.startsWith(".") &&
      c.parentURL?.includes("/app/") &&
      !s.endsWith(".ts")
    )
      return next(s + ".ts", c);
    return next(s, c);
  },
});
const { testArchive } = await import("./archive.mjs");
const { POST } = await import("../app/api/library/route.ts");
const { POST: daily } = await import("../app/api/diary/sync/route.ts");
const { database } = await import("../app/api/library/database.ts");
hooks.deregister();
authHooks.deregister();
const db = await database();
const origin = "https://example.org";
async function call(data) {
  const response = await POST(
    new NextRequest(origin + "/api/library", {
      method: "POST",
      headers: {
        origin,
        host: "example.org",
        "content-type": "application/json",
      },
      body: JSON.stringify(data),
    }),
  );
  assert.equal(response.status, 200, data.action);
}
identity.signIn();
await call(profile);
await call({ action: "letterboxd", letterboxd: "cinema" });
await call(preferences);
await call({ action: "preview" });
await testArchive(db, call, identity);

let feeds = 0;
for (const [i, handle] of ["aa", "bb", "cc", "dd", "ee", "ff", "AA"].entries())
  await db.execute({
    sql: "INSERT INTO diary_profiles(owner,handle) VALUES (?,?)",
    args: ["owner" + i, handle],
  });
globalThis.fetch = async () => {
  feeds++;
  return new Response(
    "<rss><channel><item><link>log</link><letterboxd:watchedDate>2026-01-01</letterboxd:watchedDate><letterboxd:filmTitle>Example</letterboxd:filmTitle></item></channel></rss>",
  );
};
// Test the endpoint independently of the private scheduler.
async function batch(after = "") {
  const url = new URL("/api/diary/sync", origin);
  url.searchParams.set("after", after);
  const response = await daily(
    new Request(url, {
      method: "POST",
      headers: { authorization: "Bearer " + process.env.DIARY_SYNC_SECRET },
    }),
  );
  assert.equal(response.status, 200);
  return response.json();
}
const first = await batch();
assert.deepEqual(first, { processed: 4, failed: 0, next: "dd" });
assert.deepEqual(await batch(first.next), {
  processed: 2,
  failed: 0,
  next: null,
});
assert.equal(feeds, 6);
assert.equal(
  (await db.execute({ sql: "SELECT * FROM diary_entries", args: [] })).rows
    .length,
  7,
);
assert.deepEqual(await batch(), { processed: 0, failed: 0, next: null });
assert.equal(feeds, 6);
console.log("SQLite archive, diary sync pagination and repeat runs passed");
