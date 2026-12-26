import { XMLParser } from "fast-xml-parser";
import { decode } from "he";
import { blank, type Film } from "../../model";

// Route bundles in one worker can load separate copies of this module.
// Share only pending public XML. Each caller owns its films and error bodies.
type Downloads = Map<string, Promise<string | null>>;
const worker = globalThis as typeof globalThis & {
  filmstripPublicFeeds?: Downloads;
};
const pending: Downloads = (worker.filmstripPublicFeeds ??= new Map());
const maxPending = 64;

async function download(url: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(9000),
    cache: "no-store",
  });
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => {});
    if (response.status === 404) return null;
    throw Error();
  }
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of response.body) {
    text += decoder.decode(chunk, { stream: true });
    if (text.length > 4e6) throw Error();
  }
  text += decoder.decode();
  if (text.length > 4e6 || !text.includes("<rss")) throw Error();
  return text;
}

function feedText(url: string) {
  const active = pending.get(url);
  if (active) return active;
  // Bound the registry without dropping requests or evicting active downloads.
  if (pending.size >= maxPending) return download(url);
  const task = download(url).finally(() => pending.delete(url));
  pending.set(url, task);
  return task;
}

export async function publicFeed(user: string, mode: "diary" | "archive") {
  if (!/^[\w-]{1,40}$/.test(user))
    return Response.json(
      { error: "Enter a valid Letterboxd username." },
      { status: 400 },
    );
  try {
    const text = await feedText("https://letterboxd.com/" + user + "/rss/");
    if (text === null)
      return Response.json(
        { error: "No profile found. Check the username." },
        { status: 404 },
      );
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
          stills: [],
          logos: [],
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
