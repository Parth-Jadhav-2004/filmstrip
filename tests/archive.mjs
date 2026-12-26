import { NextRequest } from "next/server.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { POST as sync } from "../app/api/diary/sync/route.ts";
import { GET as monthly } from "../app/api/monthly/route.ts";
import { readArchive, saveDiary } from "../app/api/diary/archive.ts";

export async function testArchive(db, call, identity) {
  async function archive(requested, preferred = "2025-12") {
    let reads = 0;
    const counted = {
      execute(statement) {
        reads++;
        return db.execute(statement);
      },
    };
    const result = await readArchive(
      counted,
      "clerk/user_sample",
      "Cinema",
      requested,
      preferred,
    );
    assert.equal(reads, 1);
    return result;
  }
  const originalFetch = globalThis.fetch;
  const token = randomUUID();
  process.env.DIARY_SYNC_SECRET = token;
  const endpoint = "https://example.org/api/diary/sync";
  const run = async () =>
    (
      await sync(
        new Request(endpoint, {
          method: "POST",
          headers: { authorization: "Bearer " + token },
        }),
      )
    ).json();
  const get = async (user, params = "preferred=2025-12") =>
    (
      await monthly(
        new NextRequest(
          "https://example.org/api/monthly?user=" + user + "&" + params,
        ),
      )
    ).json();
  let feeds = 0,
    offline = false;
  let rows = [];
  const film = (id, date, rating = 4) =>
    "<item><link>https://letterboxd.com/cinema/film/example/" +
    id +
    "/</link><letterboxd:filmTitle>Example</letterboxd:filmTitle><letterboxd:watchedDate>" +
    date +
    "</letterboxd:watchedDate><letterboxd:memberRating>" +
    rating +
    "</letterboxd:memberRating><description>Review</description></item>";
  globalThis.fetch = async (url) => {
    feeds++;
    if (offline) return new Response("", { status: 503 });
    return new Response("<rss><channel>" + rows.join("") + "</channel></rss>");
  };
  try {
    assert.equal((await sync(new Request(endpoint))).status, 401);
    assert.equal(feeds, 0);
    assert.deepEqual(await archive(""), {
      films: [],
      months: [],
      month: "",
      lastDaily: 0,
    });
    await saveDiary(db, "Cinema", []);
    const empty = await archive("");
    assert.equal(empty.month, "");
    assert.deepEqual(empty.films, []);
    assert(empty.lastDaily > 0);
    await db.execute({ sql: "UPDATE diary_sync SET completed=0", args: [] });
    rows = [film(1, "2025-12-29"), film(2, "2025-12-29"), film(3, "")];
    identity.signOut();
    assert.deepEqual(await run(), { next: null, failed: 0, processed: 1 });
    assert.deepEqual(await run(), { next: null, failed: 0, processed: 0 });
    assert.equal(feeds, 1);
    await db.execute({ sql: "UPDATE diary_sync SET completed=0", args: [] });
    offline = true;
    assert.equal((await run()).failed, 1);
    offline = false;
    rows = [
      film(2, "2025-12-29", 3),
      film(2, "2025-12-29", 5),
      film(4, "2026-01-01"),
    ];
    assert.equal((await run()).failed, 0);
    rows = [film(4, "2026-01-01")];
    assert.equal((await get("cinema")).films.length, 1);
    // Only the public download is shared across simultaneous sessions.
    const before = feeds;
    const guest = get("Cinema");
    identity.signIn();
    const [publicLog, log] = await Promise.all([guest, get("Cinema")]);
    assert.equal(feeds, before + 1);
    assert.equal(publicLog.source, "feed");
    assert.deepEqual(
      publicLog.films.map((f) => f.date),
      ["2026-01-01"],
    );
    assert.equal(publicLog.months, undefined);
    assert.equal(log.source, "archive");
    assert.equal(log.month, "2025-12");
    assert.equal(log.films.length, 2);
    assert.deepEqual(
      log.films.map((x) => x.rating),
      [4, 5],
    );
    assert(log.films.every((x) => !x.review));
    assert(log.lastDaily > 0);
    assert.deepEqual(log.months, ["2026-01", "2025-12"]);
    assert.deepEqual((await archive("")).films, log.films);
    const latest = await archive("", "2024-01");
    assert.equal(latest.month, "2026-01");
    assert.equal(latest.films.length, 1);
    assert.deepEqual(await archive("2026-01"), latest);
    const missing = await archive("2024-01");
    assert.equal(missing.month, "2024-01");
    assert.deepEqual(missing.films, []);
    assert.deepEqual(missing.months, log.months);
    assert.equal(missing.lastDaily, log.lastDaily);
    assert.equal((await get("other")).source, "feed");
    assert.equal((await get("cinema", "month=2026-01")).films.length, 1);
    offline = true;
    const saved = await get("cinema", "month=2025-12");
    assert(saved.stale);
    assert.equal(saved.films.length, 2);
    await call({ action: "letterboxd", letterboxd: "another" });
    for (const table of ["diary_entries", "diary_sync"])
      assert.equal(
        (await db.execute({ sql: "SELECT * FROM " + table, args: [] })).rows
          .length,
        0,
      );
    await call({ action: "letterboxd", letterboxd: "" });
    assert.equal((await run()).processed, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log(
    "Scheduled sync, repeat watches, rollover, session isolation, retries and unlink cleanup passed",
  );
}
