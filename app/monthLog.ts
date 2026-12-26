import { createStore, get, update } from "idb-keyval";
import { isWatchDate } from "./diary";
import type { Film } from "./model";

type ResponseLog = Omit<MonthLog, "user" | "months" | "source"> & {
  source: "api" | "feed" | "archive";
  months?: string[];
};
export type MonthLog = {
  user: string;
  month: string;
  films: Film[];
  source: "api" | "feed" | "saved" | "archive";
  lastDaily?: number;
  stale?: boolean;
  months: string[];
};
let store: ReturnType<typeof createStore> | undefined;
const archive = () => (store ??= createStore("filmstrip-monthly", "diaries"));
export function monthKey(date = new Date()) {
  return (
    date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0")
  );
}
export function monthName(month: string, year = true) {
  return new Date(month + "-01T12:00:00").toLocaleDateString("en", {
    month: "long",
    ...(year ? { year: "numeric" } : {}),
  });
}
export function adjacent(month: string, offset: number) {
  const d = new Date(month + "-01T12:00:00");
  d.setMonth(d.getMonth() + offset);
  return monthKey(d);
}
function merge(previous: Film[], data: ResponseLog) {
  // A rewatch has its own permalink. Keep it even when film and date match.
  const collected = new Map<string, Film>();
  const add = (f: Film, i: number) => {
    if (!f.title || !isWatchDate(f.date)) return;
    collected.set(f.link || [f.date, f.title, f.year, i].join("/"), f);
  };
  previous.forEach(add);
  data.films.forEach(add);
  return [...collected.values()].sort((a, b) => b.date.localeCompare(a.date));
}
export async function monthLog(
  user: string,
  requested: string,
  signal: AbortSignal,
  guest = false,
): Promise<MonthLog> {
  const key = (guest ? "guest:" : "") + user.toLowerCase();
  const now = new Date();
  const preferred =
    !requested && now.getDate() <= 7 ? adjacent(monthKey(now), -1) : "";
  let data: ResponseLog | undefined;
  let error = "Unable to load diary.";
  try {
    const result = await fetch(
      guest
        ? "/api/diary?" + new URLSearchParams({ user, view: "monthly" })
        : "/api/monthly?" +
            new URLSearchParams({ user, month: requested, preferred }),
      { signal, cache: "no-store" },
    );
    const body = await result.json();
    if (result.ok) data = body;
    else if (result.status === 400 || result.status === 404)
      throw new RangeError(body.error);
    else error = body.error || error;
  } catch (e) {
    if (signal.aborted || e instanceof RangeError) throw e;
  }
  let entries: Film[] = data?.films || [];
  if (data?.source === "feed") {
    entries = merge([], data);
    try {
      await update<Film[]>(
        key,
        (prior) => {
          entries = merge(prior || [], data);
          return entries;
        },
        archive(),
      );
    } catch {
      /* The live response works even when storage is disabled. */
    }
  } else if (!data) {
    try {
      entries = (await get<Film[]>(key, archive())) || [];
    } catch {}
    if (!entries.length) throw Error(error);
  }
  const months =
    data?.months ??
    [...new Set(entries.map((f) => f.date.slice(0, 7)))].sort().reverse();
  const month =
    requested ||
    data?.month ||
    (months.includes(preferred) ? preferred : months[0]) ||
    monthKey();
  const films = entries
    .filter((f) => f.date.startsWith(month + "-"))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    user,
    month,
    films,
    months,
    source: data?.source || "saved",
    lastDaily: data?.lastDaily,
    stale: data?.stale,
  };
}
