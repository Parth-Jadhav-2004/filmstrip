import { publicFeed } from "./feed";
export async function GET(req: Request) {
  const user =
    new URL(req.url).searchParams.get("user")?.trim().replace(/^@/, "") || "";
  const feed = await publicFeed(user, "diary");
  if (!Array.isArray(feed)) return feed;
  return Response.json(feed, { headers: { "Cache-Control": "no-store" } });
}
