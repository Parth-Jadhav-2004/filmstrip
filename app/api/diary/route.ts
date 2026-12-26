import { publicFeed } from "./feed";
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const user = params.get("user")?.trim().replace(/^@/, "") || "";
  const monthly = params.get("view") === "monthly";
  const feed = await publicFeed(user, monthly ? "archive" : "diary");
  if (!Array.isArray(feed)) return feed;
  return Response.json(
    monthly ? { films: feed, source: "feed", month: "" } : feed,
    { headers: { "Cache-Control": "no-store" } },
  );
}
