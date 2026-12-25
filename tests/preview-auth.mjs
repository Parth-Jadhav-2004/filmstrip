import assert from "node:assert/strict";
import { request } from "playwright-core";

// A plain API GET misses the handshake triggered by a browser navigation.
// Use a new cookie jar for each entry point and never log the callback URL.
const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:3194").origin;
for (const [entry, destination] of [
  ["/", "/"],
  ["/?test=with%20space&src=homepage", "/?test=with+space&src=homepage"],
  ["/login", "/login"],
  ["/signup", "/signup"],
  ["/dashboard", "/login"],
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
        assert.equal(url.pathname + url.search, destination);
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
    assert.equal((await client.get("/api/diary")).status(), 401);
    console.log(`Fresh visit ${entry} -> ${destination}, signed out`);
  } finally {
    await client.dispose();
  }
}
