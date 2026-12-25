import { timingSafeEqual } from "node:crypto";
import { syncBatch } from "../archive";

export async function POST(req: Request) {
  const secret = process.env.DIARY_SYNC_SECRET;
  if (!secret || secret.length < 32) return new Response(null, { status: 503 });
  const actual = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + secret);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return new Response(null, { status: 401 });
  const after = new URL(req.url).searchParams.get("after") || "";
  if (!/^[a-z0-9_-]{0,40}$/.test(after))
    return new Response(null, { status: 400 });
  try {
    return Response.json(await syncBatch(after), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
