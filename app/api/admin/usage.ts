import { AsyncLocalStorage } from "node:async_hooks";
import { database } from "../library/database";

export const day = 86400000;
const offset = 19800000;
export const today = (ms: number) =>
  Math.floor((ms + offset) / day) * day - offset;
export function periods(ms: number) {
  const date = new Date(ms + offset);
  const start = today(ms);
  return {
    today: start,
    week: start - ((date.getUTCDay() + 6) % 7) * day,
    month: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) - offset,
  };
}

type Counts = Map<string, { bucket: number; metric: string; total: number }>;
const counters = new AsyncLocalStorage<Counts>();

// Aggregate one catalogue request into a single write, without storing user IDs or queries.
export function count(
  event: string,
  provider: string,
  kind: string,
  value: number,
) {
  const rows = counters.getStore();
  if (!rows) return;
  const now = Date.now();
  function add(metric: string, bucket = today(now)) {
    const key = bucket + metric;
    const row = rows!.get(key);
    if (row) row.total++;
    else rows!.set(key, { bucket, metric, total: 1 });
  }
  if (event === "fallback") add("fallback");
  if (provider !== "tmdb") return;
  if (event === "request") {
    add(kind);
    add("live", Math.floor(now / 1000) * 1000);
  }
  if (event === "failure") {
    add("failed");
    if (value === 429) add("429");
  }
  if (["hit", "miss", "joined", "stale", "limited"].includes(event)) add(event);
}

export async function track<T>(work: () => Promise<T>) {
  const rows: Counts = new Map();
  try {
    return await counters.run(rows, work);
  } finally {
    if (rows.size)
      try {
        const db = await database();
        // Keep lock order consistent when different requests share counters.
        const items = [...rows.values()].sort(
          (a, b) => a.bucket - b.bucket || a.metric.localeCompare(b.metric),
        );
        await db.execute({
          sql: `INSERT INTO admin_usage(bucket,metric,total) VALUES ${items.map(() => "(?,?,?)").join(",")}
        ON CONFLICT(bucket,metric) DO UPDATE SET total=admin_usage.total+excluded.total`,
          args: items.flatMap((r) => [r.bucket, r.metric, r.total]),
        });
        if (Math.random() < 0.01)
          await db.execute({
            sql: "DELETE FROM admin_usage WHERE bucket<? OR (metric='live' AND bucket<?)",
            args: [Date.now() - 40 * day, Date.now() - 120000],
          });
      } catch {
        console.warn("Catalog counters unavailable");
      }
  }
}

export async function recordActivity(owner: string) {
  const db = await database();
  await db.execute({
    sql: `INSERT INTO admin_activity(owner,last_day) VALUES(?,?)
    ON CONFLICT(owner) DO UPDATE SET last_day=excluded.last_day
    WHERE admin_activity.last_day < excluded.last_day`,
    args: [owner, today(Date.now())],
  });
}
export async function recordSync(failed: number) {
  try {
    const db = await database();
    await db.execute({
      sql: `INSERT INTO admin_sync(id,checked,failed) VALUES(1,?,?)
      ON CONFLICT(id) DO UPDATE SET checked=excluded.checked,failed=excluded.failed`,
      args: [Date.now(), failed],
    });
  } catch {
    console.warn("Diary sync counters unavailable");
  }
}
