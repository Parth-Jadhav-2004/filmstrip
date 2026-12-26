import { blank, type Film } from "./model";
export async function api(path: string, signal?: AbortSignal) {
  const r = await fetch("/api/" + path, { signal });
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Unable to load films.");
  return result;
}
const pickerLifetime = 120_000;
export type PosterCache = {
  galleries: Map<string, { expires: number; posters: Promise<string[]> }>;
  matches: WeakMap<Film, { expires: number; film: Promise<Film> }>;
};
// Keep enriched metadata local to the original watch. Only gallery URLs
// can be shared across different watches of the same film.
async function matchWatch(watch: Film, picker?: PosterCache) {
  if (!picker) return enrich(watch, true);
  const hit = picker.matches.get(watch);
  if (hit && hit.expires > Date.now()) return hit.film;
  const entry = {
    expires: Date.now() + pickerLifetime,
    film: enrich(watch, true),
  };
  picker.matches.set(watch, entry);
  let film: Film | undefined;
  try {
    film = await entry.film;
    return film;
  } finally {
    if (film && /^\d+$/.test(film.id))
      entry.expires = Date.now() + pickerLifetime;
    else if (picker.matches.get(watch) === entry) picker.matches.delete(watch);
  }
}
async function posterChoices(cache: PosterCache["galleries"], path: string) {
  const hit = cache.get(path);
  if (hit && hit.expires > Date.now()) return hit.posters;
  cache.delete(path);
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  const posters = api(path + "&postersOnly=1").then((images) =>
    images.posters.slice(0, 24),
  );
  cache.set(path, { expires: Date.now() + pickerLifetime, posters });
  let choices: string[] = [];
  try {
    choices = await posters;
    return choices;
  } finally {
    if (!choices.length && cache.get(path)?.posters === posters)
      cache.delete(path);
  }
}
export async function loadGallery(f: Film, picker?: PosterCache) {
  const film = f.id ? f : await matchWatch(f, picker);
  if (!/^\d+$/.test(film.id)) return film;
  const path = `catalog?id=${film.id}&type=${film.type}&gallery=1`;
  const merge = (a: string[] = [], b: string[] = []) => [
    ...new Set([...a, ...b]),
  ];
  if (picker)
    return {
      ...film,
      posters: merge(film.posters, await posterChoices(picker.galleries, path)),
    };
  const images = await api(path);
  return {
    ...film,
    posters: merge(film.posters, images.posters),
    stills: merge(film.stills, images.stills),
    logos: merge(film.logos, images.logos),
    languages: { ...film.languages, ...images.languages },
    galleryLoaded: true,
  };
}
export async function enrich(f: Film, diary: boolean): Promise<Film> {
  try {
    let entry = f;
    // The feed's TMDB id distinguishes remakes and films with translated titles.
    // Fall back to a title search when a provider can't resolve that id.
    let full: Film | undefined;
    if (diary && /^\d+$/.test(f.id)) {
      const exact = await api("catalog?id=" + f.id + "&type=movie").catch(
        () => undefined,
      );
      if (exact?.id === f.id && exact.title) full = exact;
    }
    if (diary && !full) {
      const items = (await api(
        "catalog?q=" + encodeURIComponent(f.title),
      )) as Film[];
      const match =
        items.find((x) => x.type === "movie" && x.id === f.id && f.id) ||
        items.find(
          (x) =>
            x.year === f.year &&
            x.type === "movie" &&
            x.title.localeCompare(f.title, "en", { sensitivity: "base" }) === 0,
        );
      if (match) entry = match;
      else return f;
    }
    const movie: Film =
      full ??
      (await api(
        "catalog?id=" +
          encodeURIComponent(entry.id) +
          "&type=" +
          entry.type +
          "&q=" +
          encodeURIComponent(f.title),
      ));
    if (!movie.title) return f;
    return {
      ...movie,
      user: f.user,
      date: f.date,
      liked: f.liked,
      rewatch: f.rewatch,
      rating: f.rating,
      review: f.review,
      link: f.link,
      views: f.views,
      poster: movie.poster || f.poster,
      posters: Array.from(new Set([...f.posters, ...movie.posters])),
    };
  } catch {
    return f;
  }
}
async function diaryFile(file: File) {
  if (!/\.zip$/i.test(file.name)) return file;
  if (file.size > 64_000_000)
    throw Error("Large archive. Open diary.csv directly.");
  const { unzipSync } = await import("fflate");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Only inflate the diary. A Letterboxd archive can include private lists and account data.
  for (const target of ["diary.csv", "reviews.csv"]) {
    let found = false;
    const files = unzipSync(bytes, {
      filter(entry) {
        if (
          found ||
          entry.name.split("/").pop()?.toLowerCase() !== target ||
          entry.name.startsWith("__MACOSX/")
        )
          return false;
        if (entry.originalSize > 12e6)
          throw Error("Use a CSV smaller than 12 MB.");
        found = true;
        return true;
      },
    });
    const content = Object.values(files)[0];
    if (content?.length)
      return new File([new Uint8Array(content)], target, { type: "text/csv" });
  }
  throw Error("No diary.csv or reviews.csv in this ZIP.");
}
export async function readDiary(input: File) {
  const { default: Papa } = await import("papaparse");
  const file = await diaryFile(input);
  return new Promise<Film[]>((resolve, reject) => {
    if (file.size > 12e6) return reject(Error("Use a CSV smaller than 12 MB."));
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      error: reject,
      complete: (r) => {
        const films = r.data
          .filter((x) => x.Name?.trim() && x.Year?.trim())
          .map((x) => ({
            ...blank,
            title: x.Name.trim(),
            year: x.Year.trim(),
            review: x.Review || "",
            date: x["Watched Date"]?.trim() || x.Date?.trim() || "",
            rating: Math.max(0, Math.min(5, Number(x.Rating) || 0)),
            rewatch: x.Rewatch === "Yes",
          }))
          .sort((a, b) => b.date.localeCompare(a.date));

        if (!films.length)
          reject(
            Error(
              "Choose diary.csv or reviews.csv from your Letterboxd export.",
            ),
          );
        else resolve(films);
      },
    });
  });
}
export const diaryPath = (user: string) =>
  "diary?user=" + encodeURIComponent(user.trim());
export async function getDiary(user: string): Promise<Film[]> {
  const entries: Film[] = await api(diaryPath(user));
  return entries
    .filter((f) => f.title && isWatchDate(f.date))
    .sort((a, b) => b.date.localeCompare(a.date));
}
export function isWatchDate(day: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    !Number.isNaN(Date.parse(day)) &&
    new Date(day).toISOString().startsWith(day)
  );
}

// Keep reads local to one mounted account. Replacing the feed also replaces its
// entry identities, so separate watches of one film never share personal notes.
export function createDiary(handle: string) {
  // Only public title queries are reusable. Diary entries and review imports
  // carry personal notes and must never enter this cache.
  const queries = new Map<string, { films: Film[]; expires: number }>();
  const key = (query: string) =>
    query.trim().replace(/\s+/g, " ").toLowerCase();
  function cachedTitles(query: string) {
    const hit = queries.get(key(query));
    return hit && hit.expires > Date.now() ? hit.films : undefined;
  }
  async function titles(query: string, signal: AbortSignal): Promise<Film[]> {
    const hit = cachedTitles(query);
    if (hit) return hit;
    const films: Film[] = await api(
      "catalog?q=" + encodeURIComponent(query),
      signal,
    );
    if (!signal.aborted && films.length) {
      queries.delete(key(query));
      if (queries.size >= 32) queries.delete(queries.keys().next().value!);
      queries.set(key(query), { films, expires: Date.now() + 120_000 });
    }
    return films;
  }
  let pending: Promise<Film[]> | undefined;
  let recent: Film[] | undefined;
  let expires = 0;
  const loaded = new WeakMap<Film, Promise<Film>>();
  function read(refresh = false) {
    if (pending) return pending;
    if (!refresh && recent && Date.now() < expires)
      return Promise.resolve(recent);
    recent = undefined;
    pending = getDiary(handle)
      .then((entries) => {
        recent = entries;
        expires = Date.now() + 30_000;
        return entries;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  }
  function details(film: Film) {
    const cached = loaded.get(film);
    if (cached) return cached;
    const request = enrich(film, true).then((result) => {
      if (result === film) loaded.delete(film); // allow retry after catalog fallback
      return result;
    });
    loaded.set(film, request);
    return request;
  }
  return { read, details, cachedTitles, titles };
}
