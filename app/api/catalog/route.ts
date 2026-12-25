import { get } from "node:https";
import { blank, demo, type Film } from "../../model";
type Entry = {
  id: string;
  name: string;
  releaseInfo: string;
  type: string;
  poster: string;
  background: string;
  director?: string[];
  runtime?: string;
  imdb_id?: string;
};
const token = process.env.TMDB_READ_TOKEN;
const apiKey = process.env.TMDB_API_KEY;
async function read(url: string, auth = false) {
  // Keep key-bearing URLs out of Next.js fetch diagnostics and its data cache.
  if (auth && !token && apiKey) {
    const endpoint = new URL(url);
    endpoint.searchParams.set("api_key", apiKey);
    const response = await new Promise<import("node:http").IncomingMessage>(
      (resolve, reject) => {
        get(endpoint, { signal: AbortSignal.timeout(7000) }, resolve).on(
          "error",
          reject,
        );
      },
    );
    if (response.statusCode !== 200) {
      response.resume();
      throw Error("Catalog unavailable");
    }
    let body = "";
    response.setEncoding("utf8");
    for await (const chunk of response) body += chunk;
    return JSON.parse(body);
  }
  const r = await fetch(url, {
    headers: auth ? { Authorization: "Bearer " + token } : {},
    signal: AbortSignal.timeout(7000),
    next: { revalidate: 3600 },
  });
  if (!r.ok) throw Error("Catalog unavailable");
  return r.json();
}
function local(f: Film) {
  if (f.id === "tt1856101" || (f.id === "335984" && f.type === "movie"))
    return {
      ...demo,
      ...f,
      poster: demo.poster,
      still: demo.still,
      posters: [...new Set([...demo.posters, ...f.posters])],
      stills: [...new Set([...demo.stills, ...f.stills])],
      director: demo.director,
      runtime: demo.runtime,
    };
  return f;
}
function cine(m: Entry) {
  const poster = m.poster || "",
    still = m.background || "";
  return local({
    ...blank,
    title: m.name,
    year: m.releaseInfo?.slice(0, 4) || "",
    type: m.type === "series" ? "tv" : "movie",
    id: m.imdb_id || m.id,
    poster,
    still,
    posters: poster ? [poster] : [],
    stills: still ? [still] : [],
    director: Array.isArray(m.director) ? m.director.join(", ") : "",
    runtime: m.runtime?.match(/\d+/)?.[0] || "",
  });
}
const host = "https://v3-cinemeta.strem.io/";
const tmdb = "https://api.themoviedb.org/3/";
type Media = { file_path: string; iso_639_1?: string | null };
type RecordTM = {
  id: number;
  name: string;
  title: string;
  release_date: string;
  first_air_date: string;
  media_type: string;
  backdrop_path: string;
  poster_path: string;
  runtime: number;
  credits?: { crew: { name: string; job: string }[] };
  images?: { posters: Media[]; backdrops: Media[]; logos: Media[] };
};
function convert(m: RecordTM) {
  const images = (size: string, items: Media[] = [], primary?: string) =>
    Array.from(
      new Set(
        [...(primary ? [{ file_path: primary }] : []), ...items]
          .filter((x) => /\.(jpg|png|webp)$/i.test(x.file_path))
          .slice(0, 240)
          .map((x) => "https://image.tmdb.org/t/p/" + size + x.file_path),
      ),
    );
  const posters = images("w780", m.images?.posters, m.poster_path),
    stills = images("w1280", m.images?.backdrops, m.backdrop_path),
    logos = images("w500", m.images?.logos);
  const languages: Record<string, string> = {};
  for (const [group, size] of [
    ["posters", "w780"],
    ["backdrops", "w1280"],
    ["logos", "w500"],
  ] as const) {
    for (const item of m.images?.[group] || [])
      languages["https://image.tmdb.org/t/p/" + size + item.file_path] =
        item.iso_639_1 || "textless";
  }
  return local({
    ...blank,
    languages,
    id: String(m.id),
    title: m.title || m.name,
    year: (m.release_date || m.first_air_date || "").slice(0, 4),
    type: m.media_type === "tv" ? "tv" : "movie",
    director:
      m.credits?.crew
        .filter((x) => x.job === "Director")
        .map((x) => x.name)
        .join(", ") || "",
    runtime: String(m.runtime || ""),
    poster: posters[0] || "",
    still: stills[0] || "",
    posters,
    stills,
    logos,
  });
}
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams,
    q = encodeURIComponent(params.get("q")?.trim().slice(0, 110) || ""),
    id = params.get("id") || "",
    type = params.get("type") === "tv" ? "tv" : "movie";
  if (!q && !id) return Response.json([]);
  if (!q && /^\d+$/.test(id) && !token && !apiKey)
    return Response.json(
      { error: "Search by title instead." },
      { status: 404 },
    );
  try {
    if ((token || apiKey) && !id.startsWith("tt")) {
      if (/^\d+$/.test(id)) {
        // The appended gallery is locale-filtered. The standalone endpoint includes other languages.
        const path = tmdb + type + "/" + id;
        const [details, images] = await Promise.all([
          read(path + "?append_to_response=credits", true),
          read(path + "/images", true).catch(() => undefined),
        ]);
        return Response.json(
          convert({
            ...details,
            images,
            media_type: type,
          }),
        );
      }
      const data = await read(tmdb + "search/multi?query=" + q, true);
      return Response.json(
        data.results
          .filter((m: RecordTM) => ["movie", "tv"].includes(m.media_type))
          .map(convert),
      );
    }
    if (/^tt\d+$/.test(id))
      return Response.json(
        cine(
          (
            await read(
              host +
                "meta/" +
                (type === "movie" ? "movie" : "series") +
                "/" +
                id +
                ".json",
            )
          ).meta,
        ),
      );
    const groups = await Promise.allSettled(
      ["movie", "series"].map((k) =>
        read(host + "catalog/" + k + "/top/search=" + q + ".json"),
      ),
    );
    if (groups.every((x) => x.status === "rejected")) throw Error();
    const results: Film[] = groups.flatMap((x) =>
      x.status === "fulfilled" && Array.isArray(x.value?.metas)
        ? x.value.metas.map(cine)
        : [],
    );
    const priority = (f: Film) =>
      Number(f.title.toLowerCase() === decodeURIComponent(q).toLowerCase());
    return Response.json(
      results.sort((a, b) => priority(b) - priority(a)).slice(0, 32),
    );
  } catch {
    return Response.json(
      { error: "Catalog unavailable. Try again or use your own artwork." },
      { status: 502 },
    );
  }
}
