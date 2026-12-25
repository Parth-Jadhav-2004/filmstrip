import { auth, currentUser } from "@clerk/nextjs/server";
import { database, type Database } from "./database";
import { defaults, type Member } from "../../profile";
import { recordActivity, today } from "../admin/usage";

type Defer = (task: () => Promise<void>) => void;

async function lookup(
  db: Database,
  userId: string,
  defer?: Defer,
): Promise<Member | null> {
  const row = (
    await db.execute({
      sql: `SELECT a.owner,a.step,a.settings,d.handle,v.last_day FROM clerk_identities c
        JOIN studio_accounts a ON a.owner=c.owner
        LEFT JOIN admin_activity v ON v.owner=c.owner
        LEFT JOIN diary_profiles d ON d.owner=a.owner WHERE c.user_id=?`,
      args: [userId],
    })
  ).rows[0];
  if (!row) return null;
  const owner = String(row.owner);
  if (Number(row.last_day || 0) < today(Date.now())) {
    const record = () =>
      recordActivity(owner).catch(() =>
        console.warn("Activity counter unavailable"),
      );
    if (defer) defer(record);
    else await record();
  }
  return {
    ...defaults(owner),
    ...JSON.parse(String(row.settings)),
    owner,
    step: Number(row.step),
    handle: String(row.handle || ""),
  };
}

export async function member(defer?: Defer): Promise<Member | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const db = await database();
  const existing = await lookup(db, userId, defer);
  if (existing) return existing;

  // Only the first request needs Clerk's Backend API. A username can be
  // changed or reused, so it is never evidence of legacy account ownership.
  const user = await currentUser();
  if (!user || user.id !== userId) return null;
  const legacy = user.externalId?.match(/^filmstrip:([a-z0-9_-]{3,32})$/)?.[1];
  if (user.externalId && !legacy) throw Error("Unknown account mapping.");
  const owner = legacy ?? "clerk/" + userId;
  const create = legacy
    ? []
    : [
        {
          sql: "INSERT INTO users(name) VALUES (?) ON CONFLICT(name) DO NOTHING",
          args: [owner],
        },
        {
          sql: "INSERT INTO studio_accounts(owner,settings) VALUES (?,?) ON CONFLICT(owner) DO NOTHING",
          args: [owner, JSON.stringify(defaults(user.username || "Film fan"))],
        },
        {
          sql: "INSERT INTO diary_profiles(owner,handle) VALUES (?,'') ON CONFLICT(owner) DO NOTHING",
          args: [owner],
        },
      ];
  // Unique constraints serialize concurrent first visits and prevent a
  // second Clerk identity from acquiring an already-linked owner.
  await db.batch([
    ...create,
    {
      sql: `INSERT INTO clerk_identities(user_id,owner)
          SELECT ?,owner FROM studio_accounts WHERE owner=?
          ON CONFLICT(user_id) DO NOTHING`,
      args: [userId, owner],
    },
  ]);
  const linked = await lookup(db, userId, defer);
  if (!linked || linked.owner !== owner)
    throw Error("Account mapping unavailable.");
  return linked;
}
