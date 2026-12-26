import type { Film } from "../../model";
import { publicFeed } from "./feed";
import { database, type Database } from "../library/database";

export const day = 86_400_000;
const batchSize = 4;

// Each repeat viewing has its own Letterboxd permalink. Remove review text before persistence.
export function diaryEntries(rows: Film[]) {
  return rows
    .filter(
      (f) =>
        f.title &&
        /^\d{4}-\d{2}-\d{2}$/.test(f.date) &&
        Number.isFinite(Date.parse(f.date)) &&
        new Date(f.date).toISOString().startsWith(f.date),
    )
    .map((f) => ({ ...f, review: "" }));
}

export async function saveDiary(
  db: Database,
  user: string,
  films: Film[],
  owner?: string,
) {
  const handle = user.toLowerCase();
  // Postgres cannot update a conflict target twice in one INSERT. Retain
  // the final version of each permalink, including distinct repeat watches.
  const entries = new Map(
    films.map((f) => [f.link || JSON.stringify([f.date, f.title, f.year]), f]),
  );
  const rows = Array.from(entries, ([key, f]) => [
    key,
    f.date,
    JSON.stringify(f),
  ]);
  const statements: Parameters<Database["batch"]>[0] = [];
  // Stay below SQLite's parameter limit and recheck the profile link in
  // the write itself in case it changed during the RSS request.
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    statements.push({
      sql: `WITH incoming(entry_key,watched,film) AS (VALUES ${chunk.map(() => "(?,?,?)").join(",")})
   INSERT INTO diary_entries(owner,handle,entry_key,watched,film)
   SELECT p.owner,lower(p.handle),i.entry_key,i.watched,i.film
   FROM diary_profiles p CROSS JOIN incoming i
   WHERE lower(p.handle)=? ${owner ? "AND p.owner=?" : ""}
   ON CONFLICT(owner,handle,entry_key) DO UPDATE SET watched=excluded.watched, film=excluded.film
   WHERE diary_entries.watched<>excluded.watched OR diary_entries.film<>excluded.film`,
      args: [...chunk.flat(), handle, ...(owner ? [owner] : [])],
    });
  }
  // Only the scheduled run marks the whole profile group complete for this UTC day.
  if (!owner)
    statements.push({
      sql: `INSERT INTO diary_sync(owner,handle,completed)
   SELECT owner,lower(handle),? FROM diary_profiles WHERE lower(handle)=?
   ON CONFLICT(owner) DO UPDATE SET handle=excluded.handle,completed=excluded.completed`,
      args: [Date.now(), handle],
    });
  // A single upsert is already atomic. Keep chunks and sync markers together.
  if (statements.length === 1) await db.execute(statements[0]);
  else if (statements.length > 1) await db.batch(statements);
}
export async function readArchive(
  db: Database,
  owner: string,
  user: string,
  requested: string,
  preferred: string,
) {
  const args = [owner, user.toLowerCase()];
  const scope =
    "FROM diary_entries e JOIN diary_profiles p ON p.owner=e.owner AND lower(p.handle)=e.handle WHERE e.owner=? AND e.handle=?";
  // A sync can complete even when the feed contains no dated films.
  const available = await db.execute({
    sql: `SELECT DISTINCT substr(e.watched,1,7) AS month, CAST(NULL AS BIGINT) AS completed ${scope}
      UNION ALL SELECT NULL, completed FROM diary_sync WHERE owner=? AND handle=?
      ORDER BY month DESC`,
    args: [...args, ...args],
  });
  const months: string[] = [];
  let lastDaily = 0;
  for (const row of available.rows) {
    if (row.month === null) lastDaily = Number(row.completed);
    else months.push(String(row.month));
  }
  const month =
    requested || (months.includes(preferred) ? preferred : months[0]) || "";
  if (!months.includes(month)) return { films: [], months, month, lastDaily };
  const records = await db.execute({
    sql:
      "SELECT e.film " +
      scope +
      " AND e.watched>=? AND e.watched<=? ORDER BY e.watched,e.entry_key",
    args: [...args, month + "-01", month + "-31"],
  });
  return {
    films: records.rows.map((row) => JSON.parse(String(row.film)) as Film),
    months,
    month,
    lastDaily,
  };
}

export async function syncBatch(after: string) {
  const db = await database();
  const due = await db.execute({
    sql: `SELECT DISTINCT lower(p.handle) AS username FROM diary_profiles p
 LEFT JOIN diary_sync s ON s.owner=p.owner AND s.handle=lower(p.handle)
 WHERE lower(p.handle)>? AND (s.completed IS NULL OR s.completed<?)
 ORDER BY username LIMIT ?`,
    args: [after, Math.floor(Date.now() / day) * day, batchSize + 1],
  });
  const users = due.rows.slice(0, batchSize).map((r) => String(r.username));
  const results = await Promise.allSettled(
    users.map(async (user) => {
      const feed = await publicFeed(user, "archive");
      if (!Array.isArray(feed)) throw Error("Diary unavailable");
      await saveDiary(db, user, diaryEntries(feed));
    }),
  );
  return {
    next: due.rows.length > batchSize ? users.at(-1) : null,
    processed: users.length,
    failed: results.filter((r) => r.status === "rejected").length,
  };
}
