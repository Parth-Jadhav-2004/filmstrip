import { publicFeed } from "./feed";
export async function GET(req: Request) {
  const user =
    new URL(req.url).searchParams.get("user")?.trim().replace(/^@/, "") || "";
  return publicFeed(user);
}
