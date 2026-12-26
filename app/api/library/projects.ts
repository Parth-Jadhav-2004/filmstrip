import { database } from "./database";

export async function listProjects(
  owner: string,
  view: "all" | "recent" | "copies" = "all",
) {
  const db = await database();
  // A seventh row in either group indicates that Library needs a full read.
  // Keep the result bounded even for accounts with thousands of projects.
  const sql =
    view === "recent"
      ? `SELECT id,name,modified FROM (
         SELECT id,name,modified,ROW_NUMBER() OVER (
           PARTITION BY id LIKE 'draft:%' ORDER BY modified DESC,id
         ) AS position FROM projects WHERE owner=?
       ) ranked WHERE position <= 7 ORDER BY modified DESC,id`
      : `SELECT id,name,modified FROM projects WHERE owner=?
         ${view === "copies" ? "AND substr(id,1,6)<>'draft:'" : ""}
         ORDER BY modified DESC,id`;
  const records = (
    await db.execute({
      sql,
      args: [owner],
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
