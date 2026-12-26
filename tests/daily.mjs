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
const { GET: diary } = await import("../app/api/diary/route.ts");
const { GET: review } = await import("../app/api/review/route.ts");
const { GET: monthly } = await import("../app/api/monthly/route.ts");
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

// Only the public diary returns reviews. Both views still use the poster.
const poster = "https://a.ltrbxd.com/films/example.jpg";
const request = new Request(origin + "/api/diary?user=cinema");
const link = "https://letterboxd.com/cinema/film/example/";
const reviewRequest = new Request(origin + "/api/review?url=" + link);
const month = new Request(origin + "/api/monthly?user=cinema");
globalThis.fetch = async () =>
  new Response(`<rss><channel><item>
    <link>${link}</link>
    <letterboxd:filmTitle>Example</letterboxd:filmTitle>
    <letterboxd:watchedDate>2026-01-01</letterboxd:watchedDate>
    <description><![CDATA[<img src="${poster}"><p>Light &amp; shade</p>]]></description>
  </item></channel></rss>`);
const publicDiary = await diary(request);
assert.equal(publicDiary.headers.get("cache-control"), "no-store");
const [entry] = await publicDiary.json();
assert.equal(entry.review, "Light & shade");
assert.equal(entry.poster, poster);
assert.deepEqual(await (await review(reviewRequest)).json(), [entry]);
// Recheck the destination path against this request's feed, retrying failed reads.
const rss = globalThis.fetch;
const redirected = new Request(reviewRequest.url.replace("example/", "old/"));
for (const failure of [false, true]) {
  let reads = 0;
  globalThis.fetch = async (url) => {
    if (!url.endsWith("/rss/")) return Response.redirect(link);
    reads++;
    if (failure && reads === 1) return new Response(null, { status: 503 });
    return rss();
  };
  assert.deepEqual(await (await review(redirected)).json(), [entry]);
  assert.equal(reads, failure ? 2 : 1);
}
globalThis.fetch = rss;
const recap = await (await monthly(month)).json();
assert.equal(recap.source, "feed");
assert.deepEqual(recap.films, [{ ...entry, review: "" }]);
globalThis.fetch = async () => new Response(null, { status: 404 });
assert.equal((await diary(request)).status, 404);
assert.equal((await monthly(month)).status, 404);
globalThis.fetch = async (url) =>
  url === link
    ? new Response(
        '<script type="application/ld+json">{"@type":"Review","itemReviewed":{"name":"Example"},"reviewBody":"Fallback"}</script>',
      )
    : new Response(null, { status: 404 });
assert.equal((await (await review(reviewRequest)).json())[0].review, "Fallback");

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
