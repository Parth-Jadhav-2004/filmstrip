import { database, amplify, type Database } from "../library/database";
import { day, periods } from "./usage";
import { rate } from "../catalog/cache";

async function readUsage(
  db: Database,
  now: number,
  start?: ReturnType<typeof periods>,
) {
  // Only completed seconds. Catalogue counters are persisted when the request finishes.
  const end = Math.floor(now / 1000) * 1000;
  const live =
    "FROM admin_usage WHERE metric='live' AND bucket>=? AND bucket<?";
  const args = [end - 60000, end];
  // Keep the two indexed ranges separate even at midnight, when buckets overlap.
  const { rows } = await db.execute(
    start
      ? {
          sql: `SELECT bucket,NULL AS metric,total ${live}
            UNION ALL SELECT bucket,metric,total FROM admin_usage
            WHERE bucket>=? AND metric<>'live' AND bucket<=?`,
          args: [...args, Math.min(start.month, start.week), start.today],
        }
      : { sql: `SELECT bucket,total ${live}`, args },
  );
  const series = Array<number>(60).fill(0);
  const daily = [];
  for (const row of rows) {
    if (row.metric != null) daily.push(row);
    else series[(Number(row.bucket) - end) / 1000 + 60] = Number(row.total);
  }
  return { live: { now, end, series, rate }, daily };
}

export async function report(quick: boolean) {
  const db = await database();
  const now = Date.now();
  if (quick)
    return { live: (await readUsage(db, now)).live, summary: undefined };
  const start = periods(now);
  const utc = Math.floor(now / day) * day;
  const [{ live, daily }, stats, size] = await Promise.all([
    readUsage(db, now, start),
    db.execute({
      sql: `SELECT
      (SELECT count(*) FROM clerk_identities) AS registered,
      (SELECT count(*) FROM admin_activity WHERE last_day=?) AS active,
      (SELECT count(*) FROM projects) AS projects,
      (SELECT count(*) FROM diary_entries) AS entries,
      count(*) AS linked,
      count(CASE WHEN s.completed>=? THEN 1 END) AS done, max(s.completed) AS latest,
      (SELECT checked FROM admin_sync WHERE id=1) AS checked,
      (SELECT failed FROM admin_sync WHERE id=1) AS failed
      FROM diary_profiles p LEFT JOIN diary_sync s ON p.owner=s.owner AND lower(p.handle)=s.handle WHERE p.handle<>''`,
      args: [start.today, utc],
    }),
    db
      .execute({
        sql: amplify
          ? "SELECT pg_database_size(current_database()) AS bytes"
          : "SELECT page_count*page_size AS bytes FROM pragma_page_count(),pragma_page_size()",
        args: [],
      })
      .catch(() => null),
  ]);
  function totals(since: number) {
    const counts: Record<string, number> = {};
    for (const r of daily) {
      const name = String(r.metric);
      if (Number(r.bucket) >= since)
        counts[name] = (counts[name] || 0) + Number(r.total);
    }
    const {
      search = 0,
      details = 0,
      images = 0,
      hit = 0,
      miss = 0,
      stale = 0,
      failed = 0,
      fallback = 0,
      limited = 0,
      joined = 0,
    } = counts;
    return {
      requests: search + details + images,
      search,
      details,
      images,
      hit,
      miss,
      joined,
      stale,
      failed,
      fallback,
      limited,
      throttled: counts["429"] || 0,
    };
  }
  const s = stats.rows[0];
  const summary = {
    at: now,
    today: totals(start.today),
    week: totals(start.week),
    month: totals(start.month),
    registered: Number(s.registered),
    active: Number(s.active),
    projects: Number(s.projects),
    entries: Number(s.entries),
    bytes: size?.rows[0]?.bytes == null ? null : Number(size.rows[0].bytes),
    sync: {
      linked: Number(s.linked),
      done: Number(s.done),
      latest: Number(s.latest || 0),
      checked: Number(s.checked || 0),
      failed: Number(s.failed || 0),
    },
  };
  return { live, summary };
}
export type Snapshot = Awaited<ReturnType<typeof report>>;
