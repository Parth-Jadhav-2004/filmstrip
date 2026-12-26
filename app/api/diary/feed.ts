import { XMLParser } from "fast-xml-parser";
import { decode } from "he";
import { blank, type Film } from "../../model";
export async function publicFeed(user: string, mode: "diary" | "archive") {
  if (!/^[\w-]{1,40}$/.test(user))
    return Response.json(
      { error: "Enter a valid Letterboxd username." },
      { status: 400 },
    );
  try {
    const r = await fetch("https://letterboxd.com/" + user + "/rss/", {
      signal: AbortSignal.timeout(9000),
      cache: "no-store",
    });
    if (r.status === 404)
      return Response.json(
        { error: "No profile found. Check the username." },
        { status: 404 },
      );
    const text = await r.text();
    if (!r.ok || text.length > 4e6 || !text.includes("<rss")) throw Error();
    const items =
      new XMLParser({ parseTagValue: false, processEntities: false }).parse(
        text,
      ).rss.channel.item || [];
    const films: Film[] = [items]
      .flat()
      .filter((item) => item["letterboxd:filmTitle"])
      .map((item) => {
        const field = (name: string) =>
          decode(String(item["letterboxd:" + name] || ""));
        const html = String(item.description || "");
        const poster =
          html.match(
            /<img[^>]*src="(https:\/\/a\.ltrbxd\.com\/[^"]+)"/i,
          )?.[1] || "";
        const review =
          mode === "diary"
            ? decode(
                html
                  .replace(/<\/p>|<br\s*\/?>/gi, "\n")
                  .replace(/<[^>]*>/g, ""),
              )
                .trim()
                .replace(/^Watched on [^\n]+\.?$/i, "")
            : "";
        return {
          ...blank,
          title: field("filmTitle"),
          year: field("filmYear"),
          id: item["tmdb:movieId"] || "",
          rating: Number(field("memberRating")) || 0,
          liked: field("memberLike") === "Yes",
          rewatch: field("rewatch") === "Yes",
          date: field("watchedDate"),
          review,
          user,
          link: item.link,
          poster,
          posters: poster ? [poster] : [],
        };
      });
    return films;
  } catch {
    return Response.json(
      { error: "Letterboxd is unavailable. Retry or search for a title." },
      { status: 502 },
    );
  }
}
