import { database, hosted } from "./database";
import { member } from "./member";
import { identity, preferences, steps, destination } from "../../profile";
import { z } from "zod";
import { NextRequest, NextResponse } from "next/server";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}
async function handle(req: NextRequest) {
  const post = req.method === "POST";
  const mediaType = req.headers.get("content-type")?.split(";")[0].trim();
  if (
    post &&
    (req.headers.get("origin") !==
      req.nextUrl.protocol + "//" + req.headers.get("host") ||
      mediaType !== "application/json")
  )
    return fail("Invalid request.", 403);
  if (Number(req.headers.get("content-length")) > 8_000_000)
    return fail("Project exceeds the 8 MB sync limit.", 413);
  const profile = await member();
  if (!profile) return fail("Sign in again.", 401);
  const data = post ? await req.json() : {};
  const action = post ? data?.action : "list";
  const handle = String(data?.letterboxd ?? "")
    .trim()
    .replace(/^@/, "");
  if (action === "letterboxd" && handle && !/^[\w-]{1,40}$/.test(handle))
    return fail("Enter a valid Letterboxd username.");
  const db = await database();
  const now = Date.now();
  const { owner, step } = profile;
  const index = steps.indexOf(action);
  if (index >= 0 || action === "settings") {
    if (index > step || (action === "settings" && step < steps.length))
      return fail("Finish setup in order.", 403);
    const progress = Math.max(step, index + 1);
    if (action !== "letterboxd") {
      const schema =
        action === "profile"
          ? identity
          : action === "preferences"
            ? preferences
            : action === "settings"
              ? identity.extend(preferences.shape)
              : z.object({});
      const result = schema.safeParse(data);
      if (!result.success) return fail("Check your profile and preferences.");
      const current = identity.extend(preferences.shape).parse(profile);
      await db.execute({
        sql: "UPDATE studio_accounts SET settings=?,step=? WHERE owner=? AND step=?",
        args: [
          JSON.stringify({ ...current, ...result.data }),
          progress,
          owner,
          step,
        ],
      });
      return NextResponse.json({
        next: destination({ ...profile, step: progress }),
      });
    }
  }
  if (step < steps.length && action !== "letterboxd")
    return fail("Complete onboarding first.", 403);

  if (action === "letterboxd") {
    await db.batch([
      {
        sql: "UPDATE studio_accounts SET step=2 WHERE owner=? AND step=1",
        args: [owner],
      },
      {
        sql: "INSERT INTO diary_profiles (owner,handle) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET handle=excluded.handle",
        args: [owner, handle],
      },
      {
        sql: "DELETE FROM diary_entries WHERE owner=? AND handle<>?",
        args: [owner, handle.toLowerCase()],
      },
      {
        sql: "DELETE FROM diary_sync WHERE owner=? AND handle<>?",
        args: [owner, handle.toLowerCase()],
      },
    ]);
    return NextResponse.json({
      letterboxd: handle,
      next: destination({ ...profile, step: Math.max(2, step) }),
    });
  }
  if (action === "list") {
    const projects = (
      await db.execute({
        sql: "SELECT id,name,modified FROM projects WHERE owner=? ORDER BY modified DESC",
        args: [owner],
      })
    ).rows;
    return NextResponse.json(
      {
        name: profile.display,
        letterboxd: profile.handle,
        projects,
        hosted,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const id = data.id;
  if (typeof id !== "string" || !/^[a-z0-9-]{1,64}$/i.test(id))
    return fail("Invalid project.");
  if (action === "pull") {
    const row = (
      await db.execute({
        sql: "SELECT body FROM projects WHERE owner=? AND id=?",
        args: [owner, id],
      })
    ).rows[0];
    return row
      ? NextResponse.json(JSON.parse(String(row.body)))
      : fail("Project missing.", 404);
  }
  if (action === "remove") {
    const res = await db.execute({
      sql: "DELETE FROM projects WHERE owner=? AND id=? AND modified=?",
      args: [owner, id, data.modified],
    });
    return res.rowsAffected
      ? NextResponse.json({})
      : fail("Refresh and try again.", 409);
  }
  if (
    action === "push" &&
    data.item?.id === id &&
    typeof data.item.name === "string" &&
    data.item.name.length <= 80 &&
    data.item.project?.films?.length === 4 &&
    data.item.project.style
  ) {
    const body = JSON.stringify(data.item);
    if (Buffer.byteLength(body) > 8_000_000)
      return fail("Project exceeds the 8 MB sync limit.", 413);
    const res = await db.execute({
      sql: "INSERT INTO projects VALUES (?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET name=excluded.name,body=excluded.body,modified=excluded.modified WHERE projects.modified=?",
      args: [owner, id, data.item.name, body, now, data.modified || 0],
    });
    return res.rowsAffected
      ? NextResponse.json({ modified: now })
      : fail("Server copy changed. Refresh and try again.", 409);
  }
  return fail("Invalid request.");
}
export async function POST(req: NextRequest) {
  try {
    return await handle(req);
  } catch {
    return fail("Project storage unavailable.", 503);
  }
}
export const GET = POST;
