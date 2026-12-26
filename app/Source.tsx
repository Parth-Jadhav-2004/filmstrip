"use client";

import {
  ToolButton as Button,
  Box,
  Text,
  Image,
  TextInput,
  Select,
} from "./ui/editor";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { GuestDiary } from "./guest";
import { Search, LoaderCircle, Film as Movie } from "lucide-react";
import { demo, thumbnail, type Film } from "./model";
import { Modal, UploadButton } from "./controls";
import { api, enrich, type createDiary, readDiary } from "./diary";

function titleKey(text: string) {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function periodsFor(date: string) {
  const day = new Date(date + "T00:00:00Z");
  if (Number.isNaN(day.valueOf())) return [];
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return [
    date.slice(0, 4),
    date.slice(0, 7),
    "Week of " + day.toISOString().slice(0, 10),
  ];
}

export function Source({
  handle,
  flow,
  diary,
  close,
  pick,
}: {
  handle: string;
  flow?: ReturnType<typeof createDiary>;
  diary: boolean;
  close: () => void;
  pick: (movies: Film[], label?: string) => void;
}) {
  const remember = useContext(GuestDiary);
  // Remembering a first import must not restart this search or clear its results.
  const [linked] = useState(diary && !!handle);
  const [otherSources, setOtherSources] = useState(false);
  const ownDiary = linked && !otherSources ? flow : undefined;
  const [q, setQ] = useState(""),
    [results, setResults] = useState<Film[]>([]),
    [err, error] = useState(""),
    [busy, setBusy] = useState(false),
    [sort, sortBy] = useState("Recent watches"),
    [period, periodSet] = useState(""),
    [csv, csvSet] = useState(false),
    seq = useRef(0);
  // Only a different title cancels the active request and clears busy.
  const canSubmit = !!q.trim() && (diary || !busy);
  const input = useRef<HTMLInputElement>(null);
  const activeSearch = useRef<AbortController | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [limit, show] = useState(50);
  useEffect(() => {
    show(50);
  }, [period, results, sort]);
  useEffect(
    () => () => {
      activeSearch.current?.abort();
      ++seq.current;
    },
    [],
  );
  function switchSource() {
    ++seq.current;
    setOtherSources(!otherSources);
    setQ("");
    setResults([]);
    setBusy(false);
    error("");
  }
  useEffect(() => {
    if (ownDiary) search(handle);
    else input.current?.focus();
  }, [ownDiary, handle]);
  async function search(text: string, refresh = false) {
    clearTimeout(searchTimer.current);
    activeSearch.current?.abort();
    const controller = new AbortController();
    activeSearch.current = controller;
    const id = ++seq.current;
    setBusy(true);
    error("");
    setResults([]);
    periodSet("");
    csvSet(false);
    try {
      const raw = text
        .trim()
        .replace(/^(boxd\.it|(?:www\.)?letterboxd\.com)\//i, "https://$1/");
      const url = diary && /^https?:/i.test(raw) ? new URL(raw) : null;
      const review =
        url && (url.hostname === "boxd.it" || url.pathname.includes("/film/"));
      if (url && !review && !/^(www\.)?letterboxd\.com$/.test(url.hostname))
        throw Error("Use a Letterboxd profile or review URL.");
      const name = url ? url.pathname.split("/")[1] : text.trim();
      const films: Film[] = ownDiary
        ? await ownDiary.read(refresh)
        : !diary && flow
          ? await flow.titles(name, controller.signal)
          : await api(
              review
                ? "review?url=" + encodeURIComponent(raw)
                : (diary ? "diary?user=" : "catalog?q=") +
                    encodeURIComponent(name),
              controller.signal,
            );
      if (id !== seq.current) return;
      if (!films.length)
        error(diary ? "No recent diary entries found." : "No titles found.");
      setResults(films);
      if (diary && !handle && !review) remember?.(name.replace(/^@/, ""));
    } catch (e) {
      if (id === seq.current)
        error(e instanceof Error ? e.message : "Unable to load titles.");
    } finally {
      if (id === seq.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (diary || busy || q.trim().length < 2) return;
    if (flow?.cachedTitles(q)) {
      void search(q);
      return;
    }
    searchTimer.current = setTimeout(() => search(q), 420);
    return () => clearTimeout(searchTimer.current);
  }, [q, diary, flow]);
  async function upload(file: File) {
    const id = ++seq.current;
    setBusy(true);
    error("");
    try {
      const films = await readDiary(file);
      if (id !== seq.current) return;
      csvSet(true);
      setResults(films);
      periodSet("");
    } catch (e) {
      if (id === seq.current) error((e as Error).message);
    } finally {
      if (id === seq.current) setBusy(false);
    }
  }
  const { recent, periods, byDate } = useMemo(() => {
    const byDate = new Map<string, string[]>();
    const periods = new Set<string>();
    if (!diary) return { recent: results, periods, byDate };
    // Keep the menu in source order, even when the feed isn't chronological.
    for (const { date } of results) {
      if (byDate.has(date)) continue;
      const labels = periodsFor(date);
      byDate.set(date, labels);
      for (const label of labels) periods.add(label);
    }
    // readDiary already sorts uploads by descending watch date.
    const recent = csv
      ? results
      : [...results].sort((a, b) => b.date.localeCompare(a.date));
    return { recent, periods, byDate };
  }, [csv, diary, results]);
  const watches = useMemo(
    () =>
      diary && period
        ? recent.filter((f) => byDate.get(f.date)?.includes(period))
        : recent,
    [diary, recent, byDate, period],
  );
  const list = useMemo(() => {
    if (!diary || sort === "Recent watches") return watches;
    const unique = new Map<string, Film>();
    for (const film of watches) {
      const key = film.title.toLowerCase() + "-" + film.year;
      const old = unique.get(key);
      if (sort === "Highest rated") {
        if (film.rating && (!old || film.rating > old.rating))
          unique.set(key, film);
      } else
        unique.set(key, { ...(old || film), views: (old?.views || 0) + 1 });
    }
    return [...unique.values()].sort((a, b) =>
      sort === "Highest rated" ? b.rating - a.rating : b.views! - a.views!,
    );
  }, [diary, watches, sort]);
  // Paging through watches shouldn't rebuild thousands of period options.
  const periodSelect = useMemo(
    () => (
      <Select
        aria-label="Recap period"
        data={[
          { value: "all", label: csv ? "All dates" : "Recent entries" },
          ...periods,
        ]}
        value={period || "all"}
        onChange={(v) => periodSet(v === "all" ? "" : v || "")}
      />
    ),
    [csv, periods, period],
  );
  const [loading, setLoading] = useState(false);
  async function select(films: Film[]) {
    const request = ++seq.current;
    setLoading(true);
    const enriched = await Promise.all(
      films.map((f) => {
        if (films.length === 4 && f.poster) return { ...f, needsDetails: true };
        if ((!diary || (f.date && /^\d+$/.test(f.id))) && (f.poster || f.still))
          return { ...f, needsDetails: true };
        return ownDiary ? ownDiary.details(f) : enrich(f, diary);
      }),
    );
    if (request === seq.current)
      pick(
        enriched,
        sort === "Recent watches"
          ? period || sort
          : [sort, period].filter(Boolean).join(" · "),
      );
  }
  return (
    <Modal
      title={
        ownDiary
          ? "My diary"
          : diary
            ? "Import from Letterboxd"
            : "Find a film or series"
      }
      close={close}
    >
      {loading ? (
        <Text className="status">
          <LoaderCircle className="animate-spin" /> Loading artwork…
        </Text>
      ) : (
        <>
          {linked &&
            (ownDiary ? (
              <Box className="row diarySource">
                <Text>@{handle}</Text>
                <Button
                  className="subtle"
                  disabled={busy}
                  aria-label="Refresh diary"
                  onClick={() => search(handle, true)}
                >
                  Refresh
                </Button>
                <Button className="subtle" onClick={switchSource}>
                  Other sources
                </Button>
              </Box>
            ) : (
              <Button className="subtle" onClick={switchSource}>
                Back to my diary
              </Button>
            ))}
          {!ownDiary && (
            <Box
              component="form"
              className="searchForm"
              onSubmit={(e) => {
                e.preventDefault();
                if (canSubmit) search(q);
              }}
            >
              <TextInput
                aria-label={
                  diary ? "Username or review URL" : "Film or series title"
                }
                ref={input}
                value={q}
                placeholder={
                  diary
                    ? "Username, review URL or boxd.it link"
                    : "Search films and TV…"
                }
                onChange={(e) => {
                  const next = e.target.value;
                  setQ(next);
                  if (!diary && busy && titleKey(next) === titleKey(q)) return;
                  activeSearch.current?.abort();
                  ++seq.current;
                  setResults([]);
                  error("");
                  setBusy(false);
                }}
              />
              <Button type="submit" className="primary" disabled={!canSubmit}>
                {diary ? "Import" : <Search aria-label="Search" />}
              </Button>
            </Box>
          )}
          {!diary &&
            !busy &&
            !err &&
            !results.length &&
            q.trim().length < 2 && (
              <div className="searchStart">
                <p>Enter at least two characters, or try a title below.</p>
                <div>
                  {["Arrival", "Parasite", "Spirited Away"].map((title) => (
                    <Button
                      key={title}
                      className="action"
                      onClick={() => setQ(title)}
                    >
                      {title}
                    </Button>
                  ))}
                </div>
                <Button className="exampleFilm" onClick={() => pick([demo])}>
                  <Image src="/templates/cinema.webp" alt="" />
                  <span>
                    Blade Runner 2049<small>Use sample film</small>
                  </span>
                </Button>
              </div>
            )}
          {diary && !ownDiary && (
            <>
              <Text className="hint">
                Load a public profile’s recent entries or import your Letterboxd
                export for older watches.
                {remember &&
                  !handle &&
                  " This browser remembers the first profile you load for new designs."}
              </Text>
              <UploadButton
                className="action"
                accept=".csv,.zip"
                onFile={upload}
              >
                Open Letterboxd ZIP or CSV
              </UploadButton>
            </>
          )}
          {busy && (
            <Text className="status">
              {ownDiary ? "Loading diary…" : "Searching…"}
            </Text>
          )}
          {err && <Text role="alert">{err}</Text>}

          {diary && results.length > 0 && (
            <>
              <Select
                aria-label="Recap order"
                data={["Recent watches", "Highest rated", "Most watched"].map(
                  (value) => ({ value, label: value }),
                )}
                value={sort}
                onChange={(v) => sortBy(v || "Recent watches")}
              />
              <Box className="row">
                {periodSelect}
                <Button
                  className="action"
                  disabled={list.length < 4}
                  onClick={() => select(list.slice(0, 4))}
                >
                  {sort === "Recent watches"
                    ? "Use latest four"
                    : "Use top four"}
                </Button>
              </Box>
            </>
          )}
          <Box className="results">
            {list.slice(0, limit).map((f, i) => (
              <Button key={i} onClick={() => select([f])}>
                <span className="resultArt">
                  <Movie />
                  {f.poster && (
                    <Image
                      loading="lazy"
                      onError={(e) => (e.currentTarget.style.opacity = "0")}
                      onLoad={(e) => (e.currentTarget.style.opacity = "1")}
                      src={thumbnail(f.poster)}
                      alt=""
                    />
                  )}
                </span>
                <Box>
                  <Box component="b">{f.title}</Box>
                  <Box component="small">
                    {[
                      f.year,
                      f.views ? f.views + "×" : "",
                      diary ? f.date : f.type === "tv" ? "TV series" : "Film",
                      f.rating ? f.rating + " ★" : "",
                    ]
                      .filter(Boolean)
                      .join("  ·  ")}
                  </Box>
                </Box>
              </Button>
            ))}
            {list.length > limit && (
              <Button onClick={() => show(limit + 50)}>
                Show more entries
              </Button>
            )}
          </Box>
        </>
      )}
    </Modal>
  );
}
