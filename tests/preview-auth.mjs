import assert from "node:assert/strict";
import { request } from "playwright-core";
import { base } from "./session.mjs";

// A plain API GET misses the handshake triggered by a browser navigation.
// Use a new cookie jar for each entry point and never log the callback URL.
const origin = new URL(base).origin;
for (const [entry, destination] of [
  ["/", "/"],
  ["/?test=with%20space&src=homepage", "/?test=with+space&src=homepage"],
  ["/login", "/login"],
  ["/signup", "/signup"],
  ["/dashboard", "/dashboard"],
  ["/library", "/library"],
  ["/create?poster=1", "/create?poster=1"],
]) {
  const client = await request.newContext({ baseURL: origin });
  try {
    let url = new URL(entry, origin);
    let loaded = false;
    for (let hop = 0; hop < 5; hop++) {
      const response = await client
        .get(url.href, {
          headers: { accept: "text/html", "sec-fetch-dest": "document" },
          maxRedirects: 0,
        })
        .catch(() => {
          throw new Error(`Navigation failed for ${entry}`);
        });
      if (response.status() === 200) {
        const expected = new URL(destination, origin);
        assert.equal(url.pathname, expected.pathname);
        assert.equal(
          url.searchParams.toString(),
          expected.searchParams.toString(),
        );
        assert.match(response.headers()["content-type"], /text\/html/);
        loaded = true;
        break;
      }
      assert(
        [302, 303, 307, 308].includes(response.status()),
        `${entry} returned ${response.status()}`,
      );
      url = new URL(response.headers().location, url);
      assert(
        url.origin === origin,
        `${entry} left the site for a browser handshake`,
      );
      assert(!url.searchParams.has("__clerk_handshake"));
      assert(Buffer.byteLength(url.search) <= 2048);
    }
    assert(loaded, `${entry} did not finish redirecting`);
    assert.equal((await client.get("/api/diary")).status(), 400);
    assert.equal((await client.post("/api/library")).status(), 401);
    assert.equal((await client.get("/api/monthly")).status(), 401);
    if (entry === "/") {
      assert.equal((await client.get("/api/catalog")).status(), 200);
      assert.equal((await client.get("/api/image")).status(), 404);
      assert.equal((await client.get("/api/review")).status(), 400);
      assert.equal((await client.post("/api/diary")).status(), 401);
      assert.equal((await client.get("/api/admin")).status(), 401);
      assert.equal((await client.get("/api/library")).status(), 401);
    }
    console.log(`Fresh visit ${entry} -> ${destination}, signed out`);
  } finally {
    await client.dispose();
  }
}
