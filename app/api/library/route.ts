import { database, hosted } from "./database";
import { member } from "./member";
import { listProjects, projectPreviews } from "./projects";
import { identity, preferences } from "../../profileSchemas";
import { steps, destination } from "../../profile";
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
  // A tab may still be editing after the browser switched accounts.
  if (data?.owner !== undefined && data.owner !== owner)
    return fail("Account changed. Reload before saving.", 403);
  // A returning sign-in accepts the remaining defaults. Keep any profile,
  // diary and preferences already saved during the original signup.
  if (action === "skipSetup") {
    if (step < steps.length)
      await db.execute({
        sql: "UPDATE studio_accounts SET step=? WHERE owner=? AND step<?",
        args: [steps.length, owner, steps.length],
      });
    return NextResponse.json({});
  }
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
    return NextResponse.json(
      {
        name: profile.display,
        letterboxd: profile.handle,
        ...(await listProjects(
          owner,
          data.copiesOnly === true ? "copies" : "all",
        )),
        hosted,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const validId = (id: unknown) =>
    typeof id === "string" && /^[a-z0-9-]{1,64}$/i.test(id);
  if (action === "previews") {
    const { ids } = data;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 24 ||
      !ids.every(validId)
    )
      return fail("Invalid preview selection.");
    return NextResponse.json(
      await projectPreviews(owner, ids, data.draft === true),
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }
  const id = data.id;
  if (!validId(id)) return fail("Invalid project.");
  const storageId = data.draft === true ? "draft:" + id : id;
  if (action === "pull") {
    const ifRevision =
      data.draft === true &&
      data.withRevision === true &&
      Number.isSafeInteger(data.ifRevision) &&
      data.ifRevision > 0
        ? data.ifRevision
        : null;
    // Check the revision and read any changed body in the same snapshot.
    const row = (
      await db.execute({
        sql: `SELECT CASE WHEN modified=? THEN NULL ELSE body END AS body,modified
          FROM projects WHERE owner=? AND id=?`,
        args: [ifRevision, owner, storageId],
      })
    ).rows[0];
    if (!row) return fail("Project missing.", 404);
    const revision = Number(row.modified);
    if (revision === ifRevision)
      return NextResponse.json({ unchanged: true, revision });
    const item = JSON.parse(String(row.body));
    return NextResponse.json(data.withRevision ? { item, revision } : item);
  }
  if (action === "remove") {
    const res = await db.execute({
      sql: "DELETE FROM projects WHERE owner=? AND id=? AND modified=?",
      args: [owner, storageId, data.modified],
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
    // A stale browser must never recreate a deleted copy or overwrite a newer edit.
    const previous = Number(data.modified ?? 0);
    if (!Number.isSafeInteger(previous) || previous < 0)
      return fail("Invalid project version.");
    const modified = Math.max(now, previous + 1);
    const res = await db.execute(
      previous
        ? {
            sql: "UPDATE projects SET name=?,body=?,modified=? WHERE owner=? AND id=? AND modified=?",
            args: [data.item.name, body, modified, owner, storageId, previous],
          }
        : {
            sql: "INSERT INTO projects VALUES (?,?,?,?,?) ON CONFLICT(owner,id) DO NOTHING",
            args: [owner, storageId, data.item.name, body, modified],
          },
    );
    return res.rowsAffected
      ? NextResponse.json({ modified })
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
