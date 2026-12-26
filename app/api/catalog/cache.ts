import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { database, type Database } from "../library/database";
import { count } from "../admin/usage";

const hour = 3_600_000;
const staleWindow = 24 * hour;
type Kind = "search" | "details" | "images";
type Provider = "tmdb" | "cinemeta";
export class ProviderError extends Error {
  status: number;
  retryAfter: string | null;
  constructor(status: number, retryAfter: string | null = null) {
    super("Catalog request failed");
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function retryDelay(header: string | null) {
  if (header && /^\d+$/.test(header))
    return Math.max(250, Number(header) * 1000);
  const date = Date.parse(header || "");
  return Number.isFinite(date) ? Math.max(250, date - Date.now()) : 1000;
}

// Log events, never URLs, search text, keys, or personal diary data.
export function metric(
  event: string,
  provider: Provider,
  kind: Kind,
  value = 1,
) {
  count(event, provider, kind, value);
  console.info(
    JSON.stringify({ service: "catalog", event, provider, kind, value }),
  );
}

// Each environment has a separate database. Production gets 20/s and preview 5/s.
const configured = Number(process.env.TMDB_REQUESTS_PER_SECOND);
export const rate =
  Number.isInteger(configured) && configured > 0
    ? Math.min(configured, 20)
    : 20;

export function createCatalog(connect: () => Promise<Database> = database) {
  const pending = new Map<string, Promise<unknown>>();

  async function paced<T>(
    db: Database,
    provider: Provider,
    kind: Kind,
    load: () => Promise<T>,
  ) {
    // Leave a small margin for timer and database jitter.
    const spacing = provider === "tmdb" ? Math.ceil(1060 / rate) : 250;
    const deadline = Date.now() + (kind === "search" ? 11000 : 3000);
    let retried = false;
    for (;;) {
      const now = Date.now();
      // A single atomic write gives each instance a distinct time slot. Never
      // hold a DB connection or transaction while waiting on a timer or HTTP.
      const slot = (
        await db.execute({
          sql: `INSERT INTO catalog_pacing(provider,next_slot) VALUES(?,?)
          ON CONFLICT(provider) DO UPDATE SET next_slot =
            (CASE WHEN catalog_pacing.next_slot > ? THEN catalog_pacing.next_slot ELSE ? END) + ?
          WHERE catalog_pacing.next_slot <= ? AND catalog_pacing.blocked_until <= ?
          RETURNING next_slot`,
          args: [provider, now + spacing, now, now, spacing, deadline, now],
        })
      ).rows[0];
      if (!slot) {
        metric("limited", provider, kind);
        throw new Error("Provider busy");
      }
      const target = Number(slot.next_slot) - spacing;
      const wait = target - Date.now();
      if (wait > 0) {
        metric("queue_ms", provider, kind, wait);
        await sleep(wait);
        const state = (
          await db.execute({
            sql: "SELECT blocked_until FROM catalog_pacing WHERE provider=?",
            args: [provider],
          })
        ).rows[0];
        // Discard queued work invalidated by a 429, even if its pause has ended.
        if (Number(state.blocked_until) > now)
          throw new Error("Provider paused");
      }
      // A delayed DB reply or timer can compress consecutive reservations
      // into the same second. Rejoin the queue instead of sending a burst.
      const late = Date.now() - target;
      if (provider === "tmdb" && late >= spacing * rate - 1000) {
        if (Date.now() >= deadline) throw new Error("Missed slot");
        metric("rescheduled", provider, kind);
        continue;
      }
      if (provider === "cinemeta" && late > 250) throw new Error("Missed slot");
      metric("request", provider, kind);
      try {
        return await load();
      } catch (error) {
        const status = error instanceof ProviderError ? error.status : 0;
        metric("failure", provider, kind, status);
        if (status !== 429 || !(error instanceof ProviderError)) throw error;
        const delay = retryDelay(error.retryAfter);
        const until = Date.now() + delay;
        await db.execute({
          sql: "UPDATE catalog_pacing SET blocked_until=?,next_slot=? WHERE provider=? AND blocked_until < ?",
          args: [until, until, provider, until],
        });
        if (retried || delay > 1500 || until > deadline) throw error;
        retried = true;
        await sleep(delay + Math.random() * 100);
      }
    }
  }

  async function resolve<T>(
    key: string,
    provider: Provider,
    kind: Kind,
    load: () => Promise<T>,
  ): Promise<T> {
    const db = await connect();
    const owner = randomUUID();
    const start = Date.now();
    let stale: T | undefined;
    let pause = 80;
    for (;;) {
      const now = Date.now();
      // Keep lease and cooldown metadata even when the payload is too old to use.
      const row = (
        await db.execute({
          sql: `SELECT CASE WHEN expires > ? THEN payload END AS payload,
            expires,lease_until,owner FROM catalog_cache WHERE cache_key=?`,
          args: [now - staleWindow, key],
        })
      ).rows[0];
      if (row?.payload) {
        stale = JSON.parse(String(row.payload));
        if (Number(row.expires) > now || Number(row.lease_until) > now) {
          metric(Number(row.expires) > now ? "hit" : "stale", provider, kind);
          return stale as T;
        }
      }
      if (row && Number(row.lease_until) > now) {
        if (!row.owner) throw new Error("Recent provider failure");
        if (now - start > 20000) throw new Error("Catalog busy");
        await sleep(pause);
        pause = Math.min(850, pause * 2);
        continue;
      }
      // Claim the miss across processes. Expiring ownership recovers after a crash.
      const lease = await db.execute({
        sql: `INSERT INTO catalog_cache(cache_key,lease_until,owner) VALUES(?,?,?)
          ON CONFLICT(cache_key) DO UPDATE SET lease_until=excluded.lease_until,owner=excluded.owner
          WHERE catalog_cache.lease_until <= ? AND catalog_cache.expires <= ?
          RETURNING owner`,
        args: [key, now + 30000, owner, now, now],
      });
      if (lease.rows.length) break;
    }
    try {
      metric("miss", provider, kind);
      const result = await paced(db, provider, kind, load);
      const expires = Date.now() + (kind === "search" ? hour : 24 * hour);
      await db.execute({
        sql: "UPDATE catalog_cache SET payload=?,expires=?,lease_until=0,owner=NULL WHERE cache_key=? AND owner=?",
        args: [JSON.stringify(result), expires, key, owner],
      });
      if (Math.random() < 0.02) {
        await db
          .execute({
            sql: `DELETE FROM catalog_cache WHERE cache_key IN
            (SELECT cache_key FROM catalog_cache WHERE expires < ? AND lease_until < ? ORDER BY expires LIMIT 200)
            AND lease_until < ? AND expires < ?`,
            args: [start - staleWindow, start, start, start - staleWindow],
          })
          .catch(() => metric("cleanup_failed", provider, kind));
      }
      return result;
    } catch (error) {
      await db.execute({
        sql: "UPDATE catalog_cache SET lease_until=?,owner=NULL WHERE cache_key=? AND owner=?",
        args: [Date.now() + 1000, key, owner],
      });
      if (stale !== undefined) {
        metric("stale", provider, kind);
        return stale;
      }
      throw error;
    }
  }

  return function cached<T>(
    provider: Provider,
    kind: Kind,
    resource: string,
    load: () => Promise<T>,
  ): Promise<T> {
    const key = createHash("sha256")
      .update(JSON.stringify([provider, kind, resource]))
      .digest("hex");
    const active = pending.get(key);
    if (active) {
      metric("joined", provider, kind);
      return active as Promise<T>;
    }
    const task = resolve(key, provider, kind, load).finally(() =>
      pending.delete(key),
    );
    pending.set(key, task);
    return task;
  };
}

export const cached = createCatalog();
