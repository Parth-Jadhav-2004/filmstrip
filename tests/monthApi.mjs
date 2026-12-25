import { authHooks } from "./identity.mjs";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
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
