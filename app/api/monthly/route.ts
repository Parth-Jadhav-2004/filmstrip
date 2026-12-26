import type { NextRequest } from "next/server";
import { member } from "../library/member";
import { steps } from "../../profile";
import { database } from "../library/database";
import { publicFeed } from "../diary/feed";
import { diaryEntries, saveDiary, readArchive } from "../diary/archive";
import { blank, type Film } from "../../model";

const base = "https://api.letterboxd.com/api/v0/";
const client = process.env.LETTERBOXD_CLIENT_ID,
  secret = process.env.LETTERBOXD_CLIENT_SECRET;
const timeoutMs = 12000;
type Credentials = { access: string; until: number };
let credentials: Credentials | undefined;
let refreshing: Promise<Credentials> | undefined;

async function refreshToken(): Promise<Credentials> {
  if (!client || !secret) throw Error();
  const response = await fetch(base + "auth/token", {
    method: "POST",
    headers: { Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: client,
      client_secret: secret,
    }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw Error();
  const data = await response.json();
  if (!data.access_token) throw Error();
  credentials = {
    access: data.access_token,
    until: Date.now() + 1000 * (Number(data.expires_in || 0) - 60),
  };
  return credentials;
}

async function token(signal: AbortSignal) {
  if (credentials && credentials.until > Date.now()) return credentials;
  refreshing ??= refreshToken().finally(() => {
    refreshing = undefined;
  });

  // Each member can time out without cancelling the app's shared refresh.
  const timeout = Promise.withResolvers<never>();
  const abort = () => timeout.reject(signal.reason);
  signal.addEventListener("abort", abort);
  try {
    return await Promise.race([refreshing, timeout.promise]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
type Member = { id: string; username: string };
type Production = {
  name: string;
  releaseYear?: number;
  poster?: { sizes: { width: number; url: string }[] };
};
type Entry = {
  id: string;
  owner: Member;
  diaryDetails?: { diaryDate: string; rewatch?: boolean };
  rating?: number;
  film?: Production;
  production?: Production;
};
async function official(user: string, month: string) {
  const signal = AbortSignal.timeout(timeoutMs);
  const current = await token(signal);
  async function read<T>(
    path: string,
    params: Record<string, string>,
  ): Promise<{ items: T[]; next?: string }> {
    const r = await fetch(
      base + path + "?" + new URLSearchParams({ perPage: "100", ...params }),
      {
        headers: { Authorization: "Bearer " + current.access },
        cache: "no-store",
        signal,
        redirect: "error",
      },
    );
    if (r.status === 401 && credentials === current) credentials = undefined;
    if (!r.ok) throw Error();
    return r.json();
  }
  const search = await read<{ member?: Member; item?: Member }>("search", {
    input: user,
    include: "MemberSearchItem",
  });
  const member = search.items
    .map((row) => row.member || row.item)
    .find((m) => m?.username?.toLowerCase() === user.toLowerCase());
  if (!member?.id) throw Error();
  const params: Record<string, string> = {
    member: member.id,
    memberRelationship: "Owner",
    where: "HasDiaryDate",
    sort: "Date",
  };
  if (!month) {
    const first = await read<Entry>("log-entries", { ...params, perPage: "1" });
    month = first.items[0]?.diaryDetails?.diaryDate?.slice(0, 7) || "";
    if (!month) return { month, films: [] };
  }
  params.year = month.slice(0, 4);
  params.month = String(Number(month.slice(-2)));
  const films: Film[] = [],
    seen = new Set<string>(),
    cursors = new Set<string>();
  do {
    const page = await read<Entry>("log-entries", params);
    for (const entry of page.items) {
      const date = entry.diaryDetails?.diaryDate;
      const film = entry.film || entry.production;
      if (
        !entry.id ||
        !date?.startsWith(month + "-") ||
        !film?.name ||
        entry.owner?.id !== member.id
      )
        throw Error();
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      const art =
        film.poster?.sizes
          ?.filter((s) => s.url.startsWith("https://a.ltrbxd.com/"))
          .sort((a, b) => b.width - a.width)[0]?.url || "";
      films.push({
        ...blank,
        title: film.name,
        year: String(film.releaseYear || ""),
        user,
        date,
        poster: art,
        posters: art ? [art] : [],
        rating: entry.rating || 0,
        rewatch: !!entry.diaryDetails?.rewatch,
        link: entry.id,
      });
    }
    if (!page.next) break;
    if (cursors.has(page.next) || cursors.size >= 50 || films.length > 2000)
      throw Error();
    cursors.add(page.next);
    params.cursor = page.next;
  } while (!signal.aborted);
  if (signal.aborted) throw Error();
  return { month, films };
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const user = (url.searchParams.get("user") || "").trim().replace(/^@/, "");
  const month = url.searchParams.get("month") || "";
  const preferred = url.searchParams.get("preferred") || "";
  if (
    !/^[\w-]{1,40}$/.test(user) ||
    [month, preferred].some(
      (value) => value && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value),
    )
  )
    return Response.json(
      { error: "Invalid username or month." },
      { status: 400 },
    );
  const headers = { "Cache-Control": "private, no-store" };
  if (client && secret) {
    try {
      let result = await official(user, month || preferred);
      if (!month && preferred && !result.films.length)
        result = await official(user, "");
      return Response.json({ ...result, source: "api" }, { headers });
    } catch {
      // Never mark an interrupted or unauthorized response as a complete month.
    }
  }
  const [feed, profile] = await Promise.all([
    publicFeed(user, "archive"),
    member().catch(() => {
      console.error("Monthly account lookup unavailable.");
      return null;
    }),
  ]);
  const available = Array.isArray(feed);
  const films = available ? diaryEntries(feed) : [];
  try {
    if (
      profile &&
      profile.step === steps.length &&
      profile.handle.toLowerCase() === user.toLowerCase()
    ) {
      const db = await database();
      if (available) await saveDiary(db, user, films, profile.owner);
      const saved = await readArchive(
        db,
        profile.owner,
        user,
        month,
        preferred,
      );
      if (available || saved.months.length)
        return Response.json(
          { ...saved, source: "archive", stale: !available },
          { headers },
        );
    }
  } catch {
    // A storage outage should still allow a story from the public feed.
    console.error("Monthly diary storage unavailable.");
  }
  if (!available) return feed;
  return Response.json({ films, month, source: "feed" }, { headers });
}
