"use client";
import { useEffect, useEffectEvent, useRef, useState, useMemo } from "react";
import {
  Anchor,
  Box,
  Checkbox,
  ColorInput,
  Slider,
  Image,
  Select,
  Text,
  TextInput,
  ToolButton as Button,
} from "./ui/editor";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Share2,
  CalendarDays,
  RefreshCw,
} from "lucide-react";
import { Modal, UploadButton } from "./controls";

import { loadGallery, type PosterCache } from "./diary";
import {
  adjacent,
  monthName,
  monthKey,
  monthLog,
  type MonthLog,
} from "./monthLog";
import {
  artwork,
  loadPoster,
  defaultColors,
  type PosterHit,
  drawStory,
  paginate,
  visibleFilms,
  type Layout,
  type Artwork,
} from "./story";
import { type Film, fonts, art } from "./model";
import { Util } from "konva/lib/Util";

const empty: Film[] = [];
type Images = Awaited<ReturnType<typeof artwork>>;
function png(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error()))),
  );
}

export default function Monthly({
  defaultCredit,
  handle,
  initial,
  pending,
  close,
}: {
  defaultCredit?: string;
  handle: string;
  initial?: MonthLog;
  pending?: () => Promise<MonthLog> | undefined;
  close: () => void;
}) {
  const [user, setUser] = useState(handle),
    [credit, setCredit] = useState(defaultCredit ?? handle);
  const [log, setLog] = useState(initial);
  const [request, fetchMonth] = useState<{
    user: string;
    month: string;
    pending?: typeof pending;
  } | null>(() =>
    handle && !initial ? { user: handle, month: "", pending } : null,
  );
  const [colors, setColors] = useState(defaultColors);
  const [options, setOptions] = useState<string[]>([]);
  const [visited, visit] = useState<string[]>([]);
  const month = log?.month || monthKey(),
    films = log?.films ?? empty;
  const loading = !!request;
  const [error, fail] = useState("");
  const [fontsReady, setFontsReady] = useState(false);
  const [layout, setLayout] = useState<Layout>("Auto"),
    [page, turn] = useState(0),
    [ratings, rate] = useState(true);
  const [snapshot, setImages] = useState<{ films: Film[]; images: Images }>(),
    [saving, save] = useState(false);
  const originals = snapshot?.films === films ? snapshot.images : undefined;
  const [replacements, replace] = useState<Map<string, Artwork>>(new Map());
  // Identify a watch independently of the current slide or a refreshed Film object.
  const keys = useMemo(
    () =>
      new Map(
        films.map((f, i) => [
          f,
          f.link || JSON.stringify([f.date, f.title, f.year, i]),
        ]),
      ),
    [films],
  );

  const [artIndex, editPoster] = useState<number | null>(null);
  const [decoding, setDecoding] = useState(false);
  const images = useMemo(() => {
    if (!originals) return;
    if (!replacements.size) return originals;
    const result = new Map(originals);
    for (const [entry, key] of keys) {
      const edit = replacements.get(key);
      if (edit) result.set(entry, edit);
    }
    return result;
  }, [originals, replacements, keys]);
  const link = useRef<HTMLAnchorElement>(null),
    seq = useRef(0);
  const cache = useRef(new Map<string, Promise<Artwork>>());
  const picker = useRef<PosterCache>({
    galleries: new Map(),
    matches: new WeakMap(),
  });
  const months = useMemo(() => {
    const values = new Set([month, ...(log?.months || []), ...visited]);
    for (let i = 0; i < 24; i++) {
      values.add(adjacent(monthKey(), -i));
      values.add(adjacent(month, -i));
    }
    return [...values].sort().reverse();
  }, [log, month, visited]);
  const slides = useMemo(() => paginate(films, layout), [films, layout]);
  const editing = artIndex === null ? undefined : films[artIndex];
  const card = slides[page];
  const visible = useMemo(() => (card ? visibleFilms(card) : []), [card]);
  const done = originals?.size ?? 0;
  const missing = images
    ? films.filter((f) => images.has(f) && !images.get(f)?.poster).length
    : 0;
  const ready = fontsReady && !!images && visible.every((f) => images.has(f));
  // Keep the same slide visible while encoding an edit. Only the exact
  // revision shown in the controls can be downloaded or shared.
  const revision = useMemo(
    () => ({ card, month, page, credit, colors, ratings, replacements }),
    [card, month, page, credit, colors, ratings, replacements],
  );
  const [rendered, show] = useState<{
    url: string;
    file: File;
    hits: PosterHit[];
    revision: typeof revision;
  }>();
  const preview =
    ready && rendered?.revision.card === card ? rendered : undefined;
  const canExport = preview?.revision === revision && !saving && !decoding;
  function focusPoster(index: number) {
    editPoster(index);
    const hidden =
      layout === "Calendar" &&
      films.findIndex((f) => f.date === films[index].date) !== index;
    if (hidden) setLayout("Grid");
    const target = (hidden ? paginate(films, "Grid") : slides).findIndex(
      (slide) => slide.films.includes(films[index]),
    );
    if (target >= 0) turn(target);
  }
  useEffect(() => {
    setOptions([]);
    if (!editing) return;
    let ignore = false;
    loadGallery(editing, picker.current)
      .catch(() => editing)
      .then((f) => {
        if (!ignore)
          setOptions(
            [
              ...new Set([f.poster, ...(f.posters || [])].filter(Boolean)),
            ].slice(0, 24),
          );
      });
    return () => {
      ignore = true;
    };
  }, [editing]);
  async function changeArt(url: string) {
    if (!editing || decoding || saving) return;
    const id = seq.current;
    setDecoding(true);
    fail("");
    try {
      const poster = await loadPoster(url);
      if (id !== seq.current) return;
      if (!poster) fail("Unable to read the image.");
      else
        replace((current) =>
          new Map(current).set(keys.get(editing)!, { poster }),
        );
    } finally {
      setDecoding(false);
    }
  }
  async function uploadPoster(file: File) {
    if (!editing || decoding || saving) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 10e6
    ) {
      fail("Use a JPG, PNG or WebP up to 10 MB.");
      return;
    }
    const id = seq.current;
    const url = URL.createObjectURL(file);
    setDecoding(true);
    fail("");
    try {
      const poster = Util.createImageElement();
      poster.src = url;
      await poster.decode();
      if (seq.current === id)
        replace((current) =>
          new Map(current).set(keys.get(editing)!, { poster }),
        );
    } catch {
      fail("Unable to read the image.");
    } finally {
      URL.revokeObjectURL(url);
      setDecoding(false);
    }
  }
  useEffect(() => {
    if (log)
      visit((prior) =>
        prior.includes(log.month) ? prior : [...prior, log.month],
      );
  }, [log]);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    fail("");
    // Studio owns the suggestion. Closing the modal only stops our listener.
    const load =
      request.pending?.() ??
      monthLog(request.user, request.month, controller.signal);
    load
      .then((result) => {
        if (controller.signal.aborted) return;
        setImages(undefined);
        show(undefined);
        editPoster(null);
        turn(0);
        setLog(result);
        if (!request.month) setCredit(defaultCredit ?? result.user);
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) fetchMonth(null);
      });
    return () => controller.abort();
  }, [request]);
  function navigate(value: string) {
    if (log) fetchMonth({ user: log.user, month: value });
  }
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  useEffect(() => {
    Promise.all(
      fonts
        .slice(1, 4)
        .map((f) => document.fonts.load('38px "' + f + '"').catch(() => {})),
    ).then(() => setFontsReady(true));
  }, []);
  const completesSlide = useEffectEvent(
    (map: ReadonlyMap<Film, Artwork>, film: Film) =>
      visible.includes(film) && visible.every((f) => map.has(f)),
  );
  useEffect(() => {
    if (!films.length) return;
    const controller = new AbortController();
    let timer: number | undefined;
    artwork(films, cache.current, controller.signal, (count, map, film) => {
      // Snapshot the workers' growing map. Batch background updates, but
      // publish the selected slide immediately, even out of request order.
      function publish() {
        window.clearTimeout(timer);
        timer = undefined;
        setImages({ films, images: new Map(map) });
      }
      if (count === films.length || completesSlide(map, film)) publish();
      else timer ??= window.setTimeout(publish, 200);
    });
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [films]);
  function render(i: number, hits?: PosterHit[]) {
    return drawStory(slides[i], films, images!, {
      month,
      credit: credit.trim(),
      page: i,
      total: slides.length,
      colors,
      hits,
      ratings,
    });
  }
  const filename = (i: number) =>
    "diary-" + month + "-" + String(i + 1).padStart(2, "0") + ".png";
  // Background completions never change a settled poster. Only redraw
  // when the active slide becomes ready or the user edits the story.
  const drawPreview = useEffectEvent((hits: PosterHit[]) => render(page, hits));
  useEffect(() => {
    let stop = false;
    if (!ready || !card) {
      show(undefined);
      return;
    }
    const hits: PosterHit[] = [];
    png(drawPreview(hits))
      .then((blob) => {
        if (stop) return;
        show({
          url: URL.createObjectURL(blob),
          hits,
          revision,
          file: new File([blob], filename(page), { type: "image/png" }),
        });
      })
      .catch(() => {
        if (!stop) {
          show(undefined);
          fail("Could not create the image.");
        }
      });
    return () => {
      stop = true;
    };
  }, [ready, revision]);
  useEffect(() => {
    if (rendered) return () => URL.revokeObjectURL(rendered.url);
  }, [rendered]);
  function download(url: string, name: string) {
    if (!link.current) return;
    link.current.href = url;
    link.current.download = name;
    link.current.click();
  }
  async function zip() {
    if (!canExport || !preview || done !== films.length) return;
    const id = seq.current;
    save(true);
    fail("");
    try {
      const { zipSync } = await import("fflate");
      const files: Record<string, Uint8Array> = {};
      for (let i = 0; i < slides.length; i++) {
        if (id !== seq.current) return;
        const blob = i === page ? preview.file : await png(render(i));
        files[filename(i)] = new Uint8Array(await blob.arrayBuffer());
      }
      if (id !== seq.current) return;
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(zipSync(files, { level: 0 }))], {
          type: "application/zip",
        }),
      );
      download(url, "diary-" + month + ".zip");
      setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch {
      fail("Could not create the image.");
    } finally {
      save(false);
    }
  }
  async function share() {
    if (!canExport || !preview) return;
    try {
      await navigator.share({ files: [preview.file] });
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        fail("Sharing unavailable. Download the PNG instead.");
    }
  }
  const source = (
    <>
      <Box
        component="form"
        className="searchForm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!loading && user.trim())
            fetchMonth({ user: user.trim().replace(/^@/, ""), month: "" });
        }}
      >
        <TextInput
          aria-label="Letterboxd username"
          placeholder="Letterboxd username"
          value={user}
          maxLength={41}
          onChange={(e) => setUser(e.target.value)}
        />
        <Button
          type="submit"
          disabled={!user.trim() || loading}
          className="primary"
        >
          Load diary
        </Button>
      </Box>
    </>
  );
  const controls = log && (
    <>
      <Box className="storyMonth">
        <Button
          className="icon"
          aria-label="Previous month"
          disabled={saving || decoding}
          onClick={() => navigate(adjacent(month, -1))}
        >
          <ChevronLeft />
        </Button>
        <Select
          aria-label="Month"
          disabled={saving || decoding}
          value={month}
          data={months.map((value) => ({
            value,
            label: monthName(value),
          }))}
          onChange={(v) => {
            if (v && v !== month) navigate(v);
          }}
        />
        <Button
          className="icon"
          aria-label="Next month"
          disabled={saving || decoding || month >= monthKey()}
          onClick={() => navigate(adjacent(month, 1))}
        >
          <ChevronRight />
        </Button>
        <Button
          className="icon"
          aria-label="Refresh"
          disabled={saving || decoding}
          onClick={() => navigate(month)}
        >
          <RefreshCw />
        </Button>
      </Box>
      <Box className="row">
        <Text component="small">
          @{log.user} · {films.length}{" "}
          {films.length === 1 ? "watch" : "watches"}
        </Text>
        <Button
          className="subtle"
          disabled={saving || decoding}
          onClick={() => {
            setLog(undefined);
            setImages(undefined);
            editPoster(null);
            replace(new Map());
            cache.current.clear();
            visit([]);
            fail("");
            show(undefined);
          }}
        >
          Change username
        </Button>
      </Box>
      {log.source === "archive" && (
        <Text className="hint">
          {log.lastDaily
            ? "Last daily sync" +
              " · " +
              new Date(log.lastDaily).toLocaleString("en", {
                dateStyle: "medium",
                timeStyle: "short",
              })
            : "Saved to your account. First daily sync pending."}{" "}
          {log.stale
            ? "Showing saved entries. Refresh to try again. Some watches may be missing."
            : "The public feed can miss watches between syncs."}
        </Text>
      )}
      {log.source !== "api" && log.source !== "archive" && (
        <Text className="hint">
          {log.source === "saved"
            ? "Showing saved entries. Refresh to try again. Some watches may be missing."
            : "Based on recent public entries seen on this device. Some watches may be missing."}
        </Text>
      )}
    </>
  );
  const selected = editing && images?.get(editing);
  const [detail, showDetail] = useState(false);
  const crop = editing && preview?.hits.find((hit) => hit.film === editing);
  useEffect(() => {
    if (!editing) showDetail(false);
  }, [editing]);
  return (
    <Modal title="Monthly Story" close={close}>
      <Anchor ref={link} hidden />
      {error && <Text role="alert">{error}</Text>}
      {loading ? (
        <Text className="status">Loading diary…</Text>
      ) : !log ? (
        source
      ) : !card ? (
        <>
          {controls}
          <Text className="status">No watches available for this month.</Text>
        </>
      ) : (
        <Box className="storyEditor">
          <Box className="storyMedia" data-detail={!!crop && detail}>
            <Box className="storyViewport">
              {preview ? (
                <Box
                  className="storyFrame"
                  aria-busy={preview.revision !== revision}
                >
                  <Image src={preview.url} alt="Monthly Story preview" />
                  {preview.hits.map(({ film, x, y, w, h }, i) => (
                    <Button
                      key={i}
                      className="storyHit"
                      disabled={decoding || saving}
                      aria-pressed={editing === film}
                      aria-label={[
                        "Edit poster",
                        film.title,
                        film.date,
                        films.indexOf(film) + 1,
                      ].join(" · ")}
                      onClick={() => focusPoster(films.indexOf(film))}
                      style={{
                        left: x / 10.8 + "%",
                        top: y / 19.2 + "%",
                        width: w / 10.8 + "%",
                        height: h / 19.2 + "%",
                      }}
                    />
                  ))}
                </Box>
              ) : (
                <Box className="storyLoading">
                  <CalendarDays />
                  <Text>
                    Loading artwork… {done} / {films.length}
                  </Text>
                </Box>
              )}
              {/* Magnify the selected rectangle from the same 1080 × 1920 render as the download. */}
              {crop && detail && preview && (
                <Box
                  className="cropDetail"
                  style={{ aspectRatio: String(crop.w / crop.h) }}
                >
                  <Image
                    alt="Selected poster crop"
                    src={preview.url}
                    style={{
                      width: (100 * 1080) / crop.w + "%",
                      height: (100 * 1920) / crop.h + "%",
                      left: (-100 * crop.x) / crop.w + "%",
                      top: (-100 * crop.y) / crop.h + "%",
                    }}
                  />
                </Box>
              )}
            </Box>
            {crop && (
              <Box className="segment cropToggle">
                <Button
                  aria-pressed={!detail}
                  onClick={() => showDetail(false)}
                >
                  Story
                </Button>
                <Button aria-pressed={detail} onClick={() => showDetail(true)}>
                  Crop detail
                </Button>
              </Box>
            )}
            {slides.length > 1 && (
              <Box className="row storyPages">
                <Button
                  className="icon"
                  aria-label="Previous slide"
                  disabled={!page || saving || decoding}
                  onClick={() => {
                    editPoster(null);
                    turn(page - 1);
                  }}
                >
                  <ChevronLeft />
                </Button>
                <Text>
                  {page + 1} / {slides.length}
                </Text>
                <Button
                  className="icon"
                  aria-label="Next slide"
                  disabled={page === slides.length - 1 || saving || decoding}
                  onClick={() => {
                    editPoster(null);
                    turn(page + 1);
                  }}
                >
                  <ChevronRight />
                </Button>
              </Box>
            )}
          </Box>
          <Box className="storyTools">
            {!editing && (
              <>
                {controls}
                <Box className="segment storyChoices">
                  {(["Auto", "Spotlight", "Grid", "Calendar"] as const).map(
                    (value) => (
                      <Button
                        disabled={saving}
                        key={value}
                        aria-pressed={value === layout}
                        onClick={() => {
                          setLayout(value);
                          turn(0);
                        }}
                      >
                        {value}
                      </Button>
                    ),
                  )}
                </Box>
                <Text className="hint">
                  {card.layout === "Calendar"
                    ? "A + badge counts extra watches on the same day. Grid shows every poster."
                    : card.layout +
                      " · " +
                      card.films.length +
                      " " +
                      "watches on this slide"}
                </Text>
                <Box className="storyColors">
                  {(["background", "accent"] as const).map((k) => (
                    <ColorInput
                      key={k}
                      label={k === "background" ? "Background" : "Accent"}
                      disabled={saving}
                      defaultValue={colors[k]}
                      onChange={(value) => {
                        if (/^#[a-f0-9]{6}$/i.test(value))
                          setColors((c) => ({ ...c, [k]: value }));
                      }}
                    />
                  ))}
                </Box>
                <TextInput
                  label="Credit"
                  value={credit}
                  disabled={saving}
                  placeholder="Optional"
                  maxLength={40}
                  onChange={(e) => setCredit(e.target.value)}
                />
                <Checkbox
                  label="Show ratings"
                  checked={ratings}
                  disabled={saving}
                  onChange={() => rate(!ratings)}
                />
              </>
            )}
            {!!missing && (
              <Text className="hint">
                Title cards for missing artwork · {missing}
              </Text>
            )}
            {(editing || ready) && (
              <Button
                className="subtle"
                disabled={saving || decoding}
                onClick={() =>
                  editing
                    ? editPoster(null)
                    : focusPoster(
                        films.indexOf(
                          card.films.find(
                            (f) => images?.has(f) && !images.get(f)?.poster,
                          ) ?? card.films[0],
                        ),
                      )
                }
              >
                {editing ? "Done editing artwork" : "Change poster"}
              </Button>
            )}
            {editing && (
              <Box className="storyRepair">
                <Select
                  aria-label="Choose a watch"
                  disabled={decoding || saving}
                  value={String(artIndex)}
                  data={films.map((f, i) => ({
                    value: String(i),
                    label:
                      i +
                      1 +
                      " · " +
                      f.date.slice(-2) +
                      " · " +
                      f.title +
                      (!images?.has(f)
                        ? " · Loading"
                        : !images.get(f)?.poster
                          ? " · Missing"
                          : ""),
                  }))}
                  onChange={(v) => v !== null && focusPoster(Number(v))}
                />
                {options.length > 0 && (
                  <Box className="storyGallery">
                    {options.map((url, i) => (
                      <Button
                        key={url}
                        disabled={decoding || saving}
                        aria-label={"Poster option" + " " + (i + 1)}
                        onClick={() => changeArt(url)}
                      >
                        <Image
                          loading="lazy"
                          src={art(
                            url.replace(
                              "image.tmdb.org/t/p/w780/",
                              "image.tmdb.org/t/p/w342/",
                            ),
                          )}
                          alt=""
                        />
                      </Button>
                    ))}
                  </Box>
                )}
                {selected?.poster &&
                  (["zoom", "horizontal", "vertical"] as const).map(
                    (key, i) => {
                      const label = [
                        "Poster zoom",
                        "Horizontal position",
                        "Vertical position",
                      ][i];
                      const value = selected[key] ?? [100, 50, 43][i];
                      return (
                        <Box key={key}>
                          <Text component="small">
                            {label} · {value}%
                          </Text>
                          <Slider
                            thumbLabel={label}
                            min={i === 0 ? 100 : 0}
                            max={i === 0 ? 250 : 100}
                            disabled={decoding || saving}
                            value={value}
                            onChange={(v) =>
                              replace((current) =>
                                new Map(current).set(keys.get(editing)!, {
                                  ...selected,
                                  [key]: v,
                                }),
                              )
                            }
                          />
                        </Box>
                      );
                    },
                  )}
                <UploadButton
                  className="action"
                  disabled={saving || decoding}
                  accept="image/jpeg,image/png,image/webp"
                  onFile={uploadPoster}
                >
                  Upload poster
                </UploadButton>
                {replacements.has(keys.get(editing)!) && (
                  <Button
                    className="subtle"
                    disabled={decoding || saving}
                    onClick={() =>
                      replace((current) => {
                        const copy = new Map(current);
                        copy.delete(keys.get(editing)!);
                        return copy;
                      })
                    }
                  >
                    Restore original
                  </Button>
                )}
              </Box>
            )}
            {preview && done < films.length && (
              <Text className="hint">
                Loading artwork… {done} / {films.length}
              </Text>
            )}
            <Button
              disabled={!canExport}
              className="primary"
              onClick={() =>
                preview && download(preview.url, preview.file.name)
              }
            >
              <Download />
              Download PNG
            </Button>
            {slides.length > 1 && (
              <Button
                className="action"
                disabled={!canExport || done !== films.length}
                onClick={zip}
              >
                {saving ? "Rendering…" : "Download all slides as ZIP"}
              </Button>
            )}
            {preview && navigator.canShare?.({ files: [preview.file] }) && (
              <Button className="action" disabled={!canExport} onClick={share}>
                <Share2 />
                Share
              </Button>
            )}
            <Text className="hint">1080 × 1920 · 9:16</Text>
          </Box>
        </Box>
      )}
    </Modal>
  );
}
