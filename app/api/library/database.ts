import type { InValue, Value } from "@libsql/client";
import type { Pool, PoolClient } from "pg";
type Stmt = { sql: string; args: InValue[] };
type Result = { rows: Record<string, Value>[]; rowsAffected: number };
export const amplify = !!(
  process.env.AMPLIFY_BACKEND_BRANCH_ARN || process.env.AMPLIFY_BACKEND_URL
);
export const hosted =
  amplify ||
  Boolean(
    process.env.TURSO_DATABASE_URL &&
    !process.env.TURSO_DATABASE_URL.startsWith("file:"),
  );

// The shared library queries use positional parameters and contain no literal question marks.
export function postgresStore(pool: Pool) {
  async function query(
    connection: Pool | PoolClient,
    { sql, args }: Stmt,
  ): Promise<Result> {
    let position = 0;
    const res = await connection.query(
      sql.replace(/\?/g, () => "$" + ++position),
      args,
    );
    return { rows: res.rows, rowsAffected: res.rowCount || 0 };
  }
  return {
    execute: (statement: Stmt) => query(pool, statement),
    async batch(statements: Stmt[]) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const results: Result[] = [];
        for (const statement of statements)
          results.push(await query(client, statement));
        await client.query("COMMIT");
        return results;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
export async function connect() {
  if (amplify) {
    const [{ createDatabaseConnector }, { Pool }] = await Promise.all([
      import("@aws-amplifygen3/db-js"),
      import("pg"),
    ]);
    const db = createDatabaseConnector();
    const pool = new Pool({
      ...(await db.pgConfig()),
      max: 4,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 9000,
    });
    pool.on("error", () =>
      console.error("Amplify database connection closed."),
    );
    return postgresStore(pool);
  }
  const { createClient } = await import("@libsql/client");
  const remote = process.env.TURSO_DATABASE_URL;

  const db = createClient({
    url: remote || "file:filmstrip.db",
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  });
  await db.batch(
    [
      "CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, salt TEXT, digest BLOB)",
      "CREATE TABLE IF NOT EXISTS studio_accounts(owner TEXT PRIMARY KEY,step INTEGER NOT NULL DEFAULT 0,settings TEXT NOT NULL DEFAULT '{}')",
      "INSERT OR IGNORE INTO studio_accounts(owner) SELECT name FROM users",
      "CREATE TABLE IF NOT EXISTS diary_profiles (owner TEXT PRIMARY KEY, handle TEXT NOT NULL)",
      "CREATE TABLE IF NOT EXISTS diary_entries (owner TEXT NOT NULL, handle TEXT NOT NULL, entry_key TEXT NOT NULL, watched TEXT NOT NULL, film TEXT NOT NULL, PRIMARY KEY(owner,handle,entry_key))",
      "CREATE INDEX IF NOT EXISTS diary_month ON diary_entries(owner,handle,watched)",
      "CREATE TABLE IF NOT EXISTS diary_sync (owner TEXT PRIMARY KEY, handle TEXT NOT NULL, completed INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS clerk_identities(user_id TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE REFERENCES users(name) ON DELETE CASCADE)",
      "CREATE TABLE IF NOT EXISTS projects (owner TEXT,id TEXT,name TEXT,body TEXT,modified INTEGER,PRIMARY KEY(owner,id))",
      "CREATE INDEX IF NOT EXISTS projects_recent ON projects(owner,(CASE WHEN substr(id,1,6)='draft:' THEN 1 ELSE 0 END),modified DESC,id)",
      "CREATE TABLE IF NOT EXISTS catalog_cache (cache_key TEXT PRIMARY KEY, payload TEXT, expires INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0, owner TEXT)",
      "CREATE INDEX IF NOT EXISTS catalog_expiry ON catalog_cache(expires)",
      "CREATE TABLE IF NOT EXISTS catalog_pacing (provider TEXT PRIMARY KEY, next_slot INTEGER NOT NULL, blocked_until INTEGER NOT NULL DEFAULT 0)",
      "CREATE TABLE IF NOT EXISTS admin_usage (bucket INTEGER NOT NULL,metric TEXT NOT NULL,total INTEGER NOT NULL,PRIMARY KEY(bucket,metric))",
      "CREATE TABLE IF NOT EXISTS admin_activity (owner TEXT PRIMARY KEY REFERENCES users(name) ON DELETE CASCADE,last_day INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS admin_sync (id INTEGER PRIMARY KEY CHECK(id=1),checked INTEGER NOT NULL,failed INTEGER NOT NULL)",
    ],
    "write",
  );

  return {
    execute: (statement: Stmt): Promise<Result> => db.execute(statement),
    batch: (statements: Stmt[]) => db.batch(statements, "write"),
  };
}

export type Database = Awaited<ReturnType<typeof connect>>;
let connection: ReturnType<typeof connect> | undefined;
export function database() {
  return (connection ??= connect().catch((error) => {
    connection = undefined;
    throw error;
  }));
}
