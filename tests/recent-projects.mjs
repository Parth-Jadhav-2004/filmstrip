import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";

process.env.TURSO_DATABASE_URL = "file::memory:";
delete process.env.AMPLIFY_BACKEND_URL;
delete process.env.AMPLIFY_BACKEND_BRANCH_ARN;
const { connect, postgresStore } =
  await import("../app/api/library/database.ts");
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (name === "./database")
      return {
        url: "data:text/javascript,export const database=async()=>globalThis.projectStore",
        shortCircuit: true,
      };
    return next(name, ctx);
  },
});
const { listProjects, recentProjects } =
  await import("../app/api/library/projects.ts");
hooks.deregister();

// Time both statements through the same driver, excluding seed and JS mapping.
const baseline = `SELECT id,name,modified FROM (
  SELECT id,name,modified,ROW_NUMBER() OVER (
    PARTITION BY id LIKE 'draft:%' ORDER BY modified DESC,id
  ) AS position FROM projects WHERE owner=?
) ranked WHERE position <= 7 ORDER BY modified DESC,id`;
async function median(db, statement) {
  const samples = [];
  for (let i = 0; i < 14; i++) {
    const start = performance.now();
    await db.execute(statement);
    if (i >= 3) samples.push(performance.now() - start);
  }
  return samples.sort((a, b) => a - b)[5].toFixed(2);
}

async function checkPlan(db, statement, postgres) {
  const explain = postgres
    ? "EXPLAIN (ANALYZE, FORMAT JSON) "
    : "EXPLAIN QUERY PLAN ";
  const { rows } = await db.execute({
    ...statement,
    sql: explain + statement.sql,
  });
  if (!postgres) {
    const searches = rows.filter((row) =>
      /SEARCH .*projects_recent/.test(row.detail),
    );
    assert.equal(searches.length, 2, JSON.stringify(rows));
    for (const row of searches)
      assert.match(row.detail, /owner=\? AND <expr>=\?/);
    return;
  }
  const scans = [];
  function visit(node) {
    if (node["Index Name"] === "projects_recent")
      scans.push(node["Actual Rows"]);
    assert(node["Actual Rows"] <= 14, JSON.stringify(node));
    for (const child of node.Plans ?? []) visit(child);
  }
  visit(rows[0]["QUERY PLAN"][0].Plan);
  assert.equal(scans.length, 2);
  assert(scans.every((count) => count <= 7));
}

async function exercise(db, postgres) {
  let statement;
  globalThis.projectStore = {
    execute(query) {
      statement = query;
      return db.execute(query);
    },
  };
  const run = (sql, ...args) => db.execute({ sql, args });
  async function seed(owner, size, draftCondition) {
    await run("INSERT INTO users VALUES (?,'','')", owner);
    await run(
      `WITH RECURSIVE numbers(i) AS (
      SELECT 1 UNION ALL SELECT i+1 FROM numbers WHERE i < ${size}
    ) INSERT INTO projects SELECT ?, CASE WHEN ${draftCondition} THEN 'draft:' ELSE '' END || i,
      'Project','{}',i/4 FROM numbers`,
      owner,
    );
  }
  async function check(owner, projectCount, draftCount) {
    const full = await listProjects(owner);
    assert.equal(full.projects.length, projectCount);
    assert.equal(full.drafts.length, draftCount);
    const limited = await listProjects(owner, "recent");
    assert.deepEqual(limited.projects, full.projects.slice(0, 7));
    assert.deepEqual(limited.drafts, full.drafts.slice(0, 7));
    assert.deepEqual(await recentProjects(owner), {
      projects: full.projects.slice(0, 6),
      drafts: full.drafts.slice(0, 6),
      partial: projectCount > 6 || draftCount > 6,
    });
  }

  for (const size of [20, 1000, 50000]) {
    const owner = "account" + size;
    await seed(owner, size, "i%2=0");
    await run("ANALYZE projects");
    const beforeMs = await median(db, { sql: baseline, args: [owner] });
    await check(owner, size / 2, size / 2);
    const afterMs = await median(db, statement);
    console.log({
      engine: postgres ? "PGlite" : "SQLite",
      size,
      beforeMs,
      afterMs,
    });
    if (size === 50000) await checkPlan(db, statement, postgres);
  }

  await check("missing", 0, 0);
  await seed("exact", 12, "i%2=0");
  await check("exact", 6, 6);
  await run(
    "INSERT INTO projects VALUES ('exact','DraFT:one','Mixed','{}',99)",
  );
  await check("exact", 7, 6);
  assert.equal((await recentProjects("exact")).projects[0].id, "DraFT:one");
  // Case-insensitive LIKE would let the two newest projects displace a draft.
  await run(
    "INSERT INTO projects VALUES ('exact','Draft:two','Mixed','{}',99)",
  );
  await check("exact", 8, 6);
  assert.deepEqual(await listProjects("exact", "copies"), {
    projects: (await listProjects("exact")).projects,
    drafts: [],
  });
  await seed("only", 7, "i>0");
  await run("UPDATE projects SET modified=1 WHERE owner='only'");
  await check("only", 0, 7);
  assert.deepEqual(
    (await recentProjects("only")).drafts.map((draft) => draft.id),
    ["1", "2", "3", "4", "5", "6"],
  );
  await seed("sparse", 10000, "i=1");
  await seed("drafts", 10000, "i>1");
  await run("ANALYZE projects");
  await check("sparse", 9999, 1);
  await checkPlan(db, statement, postgres);
  await check("drafts", 1, 9999);
  await checkPlan(db, statement, postgres);
  globalThis.projectStore = {
    execute: () => run("SELECT * FROM missing_table"),
  };
  assert.equal(await recentProjects("exact"), null);
  await assert.rejects(listProjects("exact"));
}

await exercise(await connect(), false);
const pg = new PGlite();
try {
  await pg.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
  for (const migration of [
    "20261225070148_create_filmstrip_library",
    "20261226102500_recent_projects",
  ])
    await pg.exec(await readFile("migrations/" + migration + ".sql", "utf8"));
  await exercise(postgresStore(pg), true);
} finally {
  await pg.close();
}
