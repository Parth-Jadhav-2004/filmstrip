import { authHooks } from "./identity.mjs";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mock } from "node:test";
process.env.LETTERBOXD_CLIENT_ID = "fixture";
process.env.LETTERBOXD_CLIENT_SECRET = "testing";
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith(".") &&
      context.parentURL?.includes("/app/") &&
      !specifier.endsWith(".ts")
    )
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { GET } = await import("../app/api/monthly/route.ts");
const { GET: concurrentGET } =
  await import("../app/api/monthly/route.ts?burst");
hooks.deregister();
authHooks.deregister();
const call = (query) =>
  GET(new Request("https://example.org/api/monthly?" + query));
const member = { username: "Sample", id: "sample-id" };
const entry = {
  id: "watch",
  owner: member,
  production: { name: "Example", releaseYear: 2020 },
  rating: 4,
  diaryDetails: { diaryDate: "2025-02-07" },
};
let fallback = false,
  requests = [];
globalThis.fetch = async (url, init) => {
  const u = new URL(url),
    q = u.searchParams;
  requests.push(u);
  if (u.hostname === "letterboxd.com")
    return new Response(
      "<rss><channel><item><letterboxd:filmTitle>Feed</letterboxd:filmTitle><letterboxd:watchedDate>2025-02-23</letterboxd:watchedDate></item></channel></rss>",
    );
  if (u.pathname.endsWith("/auth/token"))
    return Response.json({ access_token: "fixture", expires_in: 3600 });
  assert.equal(init.headers.Authorization, "Bearer fixture");
  if (u.pathname.endsWith("/search"))
    return Response.json({
      items: [{ member: { username: "similar", id: "other" } }, { member }],
    });
  assert.equal(q.get("member"), member.id);
  assert.equal(q.get("where"), "HasDiaryDate");
  assert.equal(q.get("memberRelationship"), "Owner");
  if (!q.has("month")) return Response.json({ items: [entry] });
  assert.equal(q.get("year"), "2025");
  assert.equal(q.get("month"), "2");
  if (!q.has("cursor")) return Response.json({ items: [entry], next: "more" });
  assert.equal(q.get("cursor"), "more");
  if (fallback) return new Response("", { status: 503 });
  return Response.json({
    items: [
      entry,
      {
        ...entry,
        id: "repeat",
        diaryDetails: { ...entry.diaryDetails, rewatch: true },
      },
    ],
  });
};
assert.equal((await call("user=sample&month=2025-13")).status, 400);
assert.equal((await call("user=bad/example")).status, 400);
assert.equal(requests.length, 0);
const latest = await (await call("user=sample")).json();
assert.equal(latest.source, "api");
assert.equal(latest.month, "2025-02");
assert.deepEqual(
  latest.films.map((f) => f.rewatch),
  [false, true],
);
assert.equal(requests.length, 5);
fallback = true;
const partial = await (await call("user=sample&month=2025-02")).json();
assert.equal(partial.source, "feed");
assert.equal(partial.films[0].title, "Feed");
assert.equal(partial.films.length, 1);
assert.equal(requests.length, 9);
console.log(
  "Monthly API validation, member matching, pagination, rewatches and interrupted requests passed",
);

const read = async (user) => {
  const url = "https://example.org/api/monthly?month=2025-02&user=" + user;
  return (await concurrentGET(new Request(url))).json();
};
let now = Date.now();
mock.method(Date, "now", () => now);
let tokens = 0,
  searches = 0,
  diaries = 0,
  rejectToken = false,
  holdToken;
const pendingSearch = Promise.withResolvers();
const lateResponse = Promise.withResolvers();
globalThis.fetch = async (url, { signal, headers }) => {
  const { pathname, searchParams } = new URL(url);
  if (pathname.endsWith("/rss/"))
    return new Response("<rss><channel><title>Feed</title></channel></rss>");
  if (pathname.endsWith("/auth/token")) {
    tokens++;
    if (rejectToken) throw Error("Offline");
    if (holdToken) await holdToken.promise;
    signal.throwIfAborted();
    // The provider can reissue the same bearer value in a new refresh.
    return Response.json({ access_token: "fixture", expires_in: 120 });
  }
  signal.throwIfAborted();
  assert.equal(headers.Authorization, "Bearer fixture");
  if (pathname.endsWith("/search")) {
    searches++;
    const username = searchParams.get("input");
    if (username === "late") {
      pendingSearch.resolve();
      return lateResponse.promise;
    }
    if (username === "unauthorized") return new Response(null, { status: 401 });
    return Response.json({ items: [{ member: { username, id: username } }] });
  }
  assert.ok(pathname.endsWith("/log-entries"));
  diaries++;
  const id = searchParams.get("member");
  return Response.json({
    items: [{ ...entry, owner: { id }, production: { name: id } }],
  });
};
async function burst(expectedTokens) {
  searches = diaries = 0;
  const users = Array.from({ length: 32 }, (_, i) => "member" + i);
  const results = await Promise.all(users.map(read));
  assert.equal(tokens, expectedTokens);
  assert.equal(searches, users.length);
  assert.equal(diaries, users.length);
  assert.deepEqual(
    results.map((r) => r.films[0].title),
    users,
  );
  assert.ok(results.every((r) => r.source === "api"));
}
await burst(1);
now += 59_999;
await burst(1);
now++; // The one-minute expiry margin has been reached.
await burst(2);

now += 60_000;
rejectToken = true;
const failed = await Promise.all(["one", "two"].map(read));
assert.ok(failed.every((r) => r.source === "feed"));
assert.equal(tokens, 3);
rejectToken = false;
await burst(4);

const late = read("late");
await pendingSearch.promise;
assert.equal((await read("unauthorized")).source, "feed");
await burst(5);
lateResponse.resolve(new Response(null, { status: 401 }));
assert.equal((await late).source, "feed");
await burst(5);

now += 60_000;
holdToken = Promise.withResolvers();
const caller = new AbortController();
mock.method(AbortSignal, "timeout", () => caller.signal, { times: 1 });
const first = read("first");
const second = read("second");
caller.abort();
assert.equal((await first).source, "feed");
holdToken.resolve();
assert.equal((await second).source, "api");
assert.equal(tokens, 6);
mock.restoreAll();
console.log(
  "Monthly token sharing, expiry, fallback, retry and timeout isolation passed",
);
