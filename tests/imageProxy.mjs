import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../app/api/image/route.ts";

for (const scenario of [
  "connected",
  "disconnect",
  "redirect disconnect",
  "timeout",
]) {
  test(`image proxy handles ${scenario}`, async (t) => {
    const client = new AbortController();
    const deadline = new AbortController();
    const timeout = t.mock.method(
      AbortSignal,
      "timeout",
      () => deadline.signal,
    );
    const calls = [];
    const signals = [];
    t.mock.method(globalThis, "fetch", async (url, { signal, redirect }) => {
      calls.push([url.hostname, redirect]);
      signals.push(signal);
      if (url.hostname === "images.metahub.space")
        return new Response(null, { status: 307 });

      if (scenario === "timeout") deadline.abort();
      if (scenario.endsWith("disconnect")) client.abort();
      signal.throwIfAborted();
      return new Response("image", {
        headers: { "content-type": "image/jpeg" },
      });
    });

    const direct = scenario === "disconnect";
    const host = direct ? "image.tmdb.org" : "images.metahub.space";
    const response = await GET(
      new Request(
        `https://example.org/api/image?src=https://${host}/poster.jpg`,
        {
          signal: client.signal,
        },
      ),
    );
    assert.deepEqual(
      calls,
      direct
        ? [[host, "manual"]]
        : [
            [host, "manual"],
            ["live.metahub.space", "error"],
          ],
    );
    assert.deepEqual(
      timeout.mock.calls.map((call) => call.arguments),
      [[12000]],
    );
    for (const signal of signals)
      assert.equal(signal.aborted, scenario !== "connected");
    if (scenario === "connected") {
      assert.equal(response.status, 200);
      assert.equal(await response.text(), "image");
    } else {
      assert.equal(response.status, 404);
    }
  });
}
