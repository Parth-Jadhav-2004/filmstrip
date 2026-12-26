import { thumbnail } from "../../model";
import { amplify, database } from "./database";

// Read only visible cards. Full listings can contain thousands of projects,
// each with several megabytes of embedded images.
export async function projectPreviews(
  owner: string,
  ids: string[],
  draft: boolean,
) {
  const db = await database();
  const prefix = draft ? "draft:" : "";
  // Read one extra character to distinguish oversized uploads from complete images.
  const limit = 65536;
  const body = amplify ? "body::json" : "body";
  const film = `${body} -> 'project' -> 'films' -> 0`;
  const { rows } = await db.execute({
    sql: `SELECT id,modified,
          substr(${body} ->> 'thumb',1,${limit + 1}) AS thumb,
          substr(${film} ->> 'still',1,${limit + 1}) AS still,
          substr(${film} ->> 'poster',1,${limit + 1}) AS poster
          FROM projects WHERE owner=? AND id IN (${ids.map(() => "?").join(",")})`,
    args: [owner, ...ids.map((id) => prefix + id)],
  });
  return rows.flatMap((row) => {
    for (const src of [row.thumb, row.still, row.poster]) {
      if (typeof src !== "string" || src.length > limit) continue;
      if (
        !/^(?:https:\/\/|\/film\/[\w.-]+$|data:image\/(?:jpeg|png|webp);base64,)/.test(
          src,
        )
      )
        continue;
      return [
        {
          id: String(row.id).slice(prefix.length),
          modified: Number(row.modified),
          thumb: thumbnail(src),
        },
      ];
    }
    return [];
  });
}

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
