import { database } from "./database";

// Match the projects_recent index and JS startsWith. SQLite LIKE ignores case.
// The seventh row tells Library whether it needs a full read.
const shelf = (draft: 0 | 1) => `
  SELECT id,name,modified FROM (
    SELECT id,name,modified FROM projects
    WHERE owner=? AND CASE WHEN substr(id,1,6)='draft:' THEN 1 ELSE 0 END = ${draft}
    ORDER BY modified DESC,id LIMIT 7
  ) shelf`;
const recentSql = `${shelf(0)} UNION ALL ${shelf(1)} ORDER BY modified DESC,id`;

export async function listProjects(
  owner: string,
  view: "all" | "recent" | "copies" = "all",
) {
  const db = await database();
  const sql =
    view === "recent"
      ? recentSql
      : `SELECT id,name,modified FROM projects WHERE owner=?
         ${view === "copies" ? "AND substr(id,1,6)<>'draft:'" : ""}
         ORDER BY modified DESC,id`;
  const records = (
    await db.execute({
      sql,
      args: view === "recent" ? [owner, owner] : [owner],
    })
  ).rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    modified: Number(row.modified),
  }));
  return {
    projects: records.filter((item) => !item.id.startsWith("draft:")),
    drafts: records
      .filter((item) => item.id.startsWith("draft:"))
      .map((item) => ({ ...item, id: item.id.slice(6) })),
  };
}

// Bound the page payload to the two visible shelves. A failed read can
// still recover via the normal library request after hydration.
export async function recentProjects(owner: string) {
  try {
    const { projects, drafts } = await listProjects(owner, "recent");
    return {
      projects: projects.slice(0, 6),
      drafts: drafts.slice(0, 6),
      partial: projects.length > 6 || drafts.length > 6,
    };
  } catch {
    return null;
  }
}

export type InitialProjects = ReturnType<typeof recentProjects>;
