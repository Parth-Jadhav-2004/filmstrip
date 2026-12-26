"use client";

import {
  ToolButton as Button,
  Box,
  Text,
  Image,
  TextInput,
  Select,
  Slider,
  Divider,
  Title,
  ColorInput,
  Checkbox,
  Textarea,
} from "./ui/editor";
import { SectionLink, navigate, clientScreen } from "./navigation";
import { createDiary, enrich, loadGallery } from "./diary";
import { CalendarDays, UserRound, LoaderCircle } from "lucide-react";
import { compose, designUsername, guestOwner, type Member } from "./profile";
import { openDraft, saveLocal, syncItem, syncWarning } from "./cloud";
import { demo, thumbnail } from "./model";
import { Library } from "./Library";
import { resolution } from "./export";
import { ExportActions } from "./ExportActions";
import Poster from "./Poster";
import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import type Konva from "konva";
import { Util } from "konva/lib/Util";
import { get, set } from "idb-keyval";
import {
  Layers,
  FolderOpen,
  ArrowLeft,
  Pencil,
  CloudCheck,
  CircleAlert,
  Film as FilmIcon,
  PanelsTopLeft,
  SlidersHorizontal,
  Type,
  Undo2,
  Redo2,
  Eye,
  Download,
  Scan,
  Minus,
  Plus,
  Maximize2,
  Search,
  Star,
  Heart,
  Repeat2,
  Check,
  RotateCcw,
  Image as ImageIcon,
  Grid2X2,
  RectangleVertical,
  Bookmark,
  ChevronRight,
  ArrowLeftRight,
  Crop,
  MoreHorizontal,
} from "lucide-react";
import { Modal, UploadButton } from "./controls";
import { Source } from "./Source";
import {
  type Part,
  type Placement,
  type Film,
  type Style,
  type Project,
  blank,
  art,
  letterboxdMark,
  duration,
  fonts,
  sizes,
  templates,
  initialStyle,
  stylePreset,
  restoreStyle,
  usesPoster,
  filmLogo,
  premiereEffects,
  templateStyle,
  positions,
} from "./model";
import { monthLog, monthName, type MonthLog } from "./monthLog";
const Monthly = clientScreen(() => import("./Monthly"), "monthly story");
const mobileEditor =
  "(max-width: 860px), (max-width: 1024px) and (max-height: 519px) and (pointer: coarse)";
const tabs = {
  Film: FilmIcon,
  Layout: PanelsTopLeft,
  Style: SlidersHorizontal,
  Text: Type,
  Layers,
};
type Tab = keyof typeof tabs;
type Dialog =
  | "latest"
  | "monthly"
  | "projects"
  | "match"
  | "import"
  | "search"
  | "preview"
  | "export"
  | "presets"
  | "more"
  | "gallery"
  | "templates"
  | "reset";
const fields = {
  title: "Title",
  year: "Year",
  runtime: "Runtime (minutes)",
  director: "Director or creator",
  date: "Watched date",
  user: "Letterboxd username",
};
const media = { still: "Backdrops", poster: "Posters", logo: "Logos" };
type Media = keyof typeof media;

function Range({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  update,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  update: (n: number) => void;
}) {
  return (
    <Box className="range">
      <Box className="row">
        {label}
        <Text component="output">
          {value}
          {unit}
        </Text>
      </Box>
      <Slider
        thumbLabel={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={update}
      />
    </Box>
  );
}
function Rating({
  value,
  change,
}: {
  value: number;
  change: (n: number) => void;
}) {
  return (
    <Box className="stars">
      {[1, 2, 3, 4, 5].map((i) => (
        <Box component="span" key={i}>
          <Star />
          <Box
            component="span"
            style={{
              width: Math.min(100, Math.max(0, (value - i + 1) * 100)) + "%",
            }}
          >
            <Star />
          </Box>
          {[i - 0.5, i].map((v) => (
            <Button
              key={v}
              aria-label={v + " stars"}
              aria-pressed={value === v}
              onClick={() => {
                change(value === v ? 0 : v);
              }}
            />
          ))}
        </Box>
      ))}
      <Box component="b">{value ? value.toFixed(1) : "—"}</Box>
    </Box>
  );
}
// Opening a dialog must not redraw the high-DPI editor behind it.
const EditorPoster = memo(Poster);

function Workspace({
  active,
  select,
  p,
  stage,
  patch,
  note,
  setNote,
  preview,
  historyActions,
  finish,
}: {
  active?: Part;
  select?: (id?: Part) => void;
  p: Project;
  stage: React.RefObject<Konva.Stage | null>;
  patch: (s: Partial<Style>) => void;
  note: string;
  setNote: (v: string) => void;
  preview: () => void;
  historyActions?: React.ReactNode;
  finish?: () => void;
}) {
  const [w, h] = sizes[p.style.size],
    box = useRef<HTMLDivElement>(null);
  const [fit, resize] = useState(0.3),
    [zoom, magnify] = useState(1),
    [safe, guides] = useState(false);
  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => {
      resize(Math.min((el.clientWidth - 28) / w, (el.clientHeight - 12) / h));
    });
    observer.observe(el);
    magnify(1);
    return () => observer.disconnect();
  }, [w, h]);

  const pinch = useRef({ distance: 0, zoom: 1 });
  const pannable = zoom > 1 && !(select && finish);
  useEffect(() => {
    const el = box.current;
    if (el && pannable && window.matchMedia(mobileEditor).matches) {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    }
  }, [pannable, zoom]);
  function stepZoom(direction: number) {
    const step = window.matchMedia(mobileEditor).matches ? 0.25 : 0.1;
    magnify(Math.min(2, Math.max(0.5, zoom + direction * step)));
  }
  const distance = (t: React.TouchList) =>
    Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const scale = fit * zoom;
  const zoomLabel = Math.round(zoom * 100) + "%";
  return (
    <Box component="main" className="workspace">
      <Box className="tools row" onPointerDown={() => select?.()}>
        <Box className="row">
          <Select
            className="format"
            aria-label="Canvas format"
            leftSection={<Crop />}
            data={Object.entries(sizes).map(([name, v]) => ({
              label: name + "  " + v[2],
              value: name,
            }))}
            value={p.style.size}
            onChange={(size) => {
              if (size) patch({ size: size as Style["size"], ...positions });
            }}
          />
          <Box component="small">
            {w} × {h} px
          </Box>
        </Box>
        <Button
          aria-label="Safe zones"
          className="subtle safe"
          aria-pressed={safe}
          onClick={() => guides(!safe)}
        >
          <Scan /> <Box component="span">Safe zones</Box>
        </Button>
        {historyActions && (
          <div className="canvasActions">{historyActions}</div>
        )}
        {finish && (
          <Button
            className="subtle finishTool"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              magnify(1);
              finish();
            }}
          >
            <Check />
            Done
          </Button>
        )}
      </Box>
      <Box
        className="canvasBox"
        data-pannable={pannable}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) select?.();
        }}
        ref={box}
        onTouchStartCapture={(e) => {
          if (e.touches.length === 2)
            pinch.current = { distance: distance(e.touches), zoom };
        }}
        onTouchMoveCapture={(e) => {
          if (e.touches.length === 2 && pinch.current.distance) {
            e.stopPropagation();
            magnify(
              Math.max(
                0.5,
                Math.min(
                  2,
                  (pinch.current.zoom * distance(e.touches)) /
                    pinch.current.distance,
                ),
              ),
            );
          }
        }}
      >
        <Box className="paper" style={{ width: w * scale, height: h * scale }}>
          <Box
            style={{
              transform: "scale(" + scale + ")",
              transformOrigin: "0 0",
              width: w,
              height: h,
            }}
          >
            <EditorPoster
              canvasScale={scale}
              active={active}
              select={select}
              project={p}
              stageRef={stage}
              change={patch}
              onState={setNote}
            />
          </Box>
          {safe && <Box className="guides" />}
        </Box>
      </Box>
      {note && (
        <Box component="small" className="note">
          {note}
        </Box>
      )}
      <Box className="zoom" role="group" aria-label="Canvas zoom">
        <Button
          aria-label="Zoom out"
          disabled={zoom <= 0.5}
          onClick={() => stepZoom(-1)}
        >
          <Minus />
        </Button>
        <Button
          aria-label={"Fit to workspace, current zoom " + zoomLabel}
          onClick={() => magnify(1)}
        >
          <span aria-live="polite" aria-atomic="true">
            {zoomLabel}
          </span>
          <span className="fitLabel">Fit</span>
        </Button>
        <Button
          aria-label="Zoom in"
          disabled={zoom >= 2}
          onClick={() => stepZoom(1)}
        >
          <Plus />
        </Button>
        <Box component="i" />
        <Button aria-label="Full preview" onClick={preview}>
          <Maximize2 />
        </Button>
      </Box>
    </Box>
  );
}
export default function Studio({
  member,
  id,
  checked,
  flow,
}: {
  flow: ReturnType<typeof createDiary>;
  member: Member;
  id: string;
  checked?: { id: string; revision?: number; at: number };
}) {
  const restored = useRef<Project | null>(null);
  const [part, setPart] = useState<Part>();
  const [mobile, setMobile] = useState(false);
  const [touch, setTouch] = useState(false);
  const [collapsed, collapse] = useState(false);
  useEffect(() => {
    const query = matchMedia(mobileEditor);
    const pointer = matchMedia("(pointer: coarse)");
    const updatePointer = () => setTouch(pointer.matches);
    const sync = () => {
      setMobile(query.matches);
      collapse(query.matches);
      setPart(undefined);
    };
    sync();
    updatePointer();
    pointer.addEventListener("change", updatePointer);
    query.addEventListener("change", sync);
    return () => {
      query.removeEventListener("change", sync);
      pointer.removeEventListener("change", updatePointer);
    };
  }, []);
  const [missing, unavailable] = useState(false);

  const [filter, filterBy] = useState("all");
  const [p, update] = useState(() => compose(member, demo)),
    [tab, setTab] = useState<Tab>("Film"),
    [slot, focusSlot] = useState(0),
    [mode, choose] = useState<Media>("still");
  const [modal, open] = useState<Dialog | null>(null),
    [toast, say] = useState(""),
    [note, setNote] = useState("Loading artwork…"),
    [ready, init] = useState(false),
    [saved, saveStatus] = useState("Saving…");
  const [presets, styles] = useState<
      Record<string, ReturnType<typeof stylePreset>>
    >({}),
    [name, setName] = useState("");
  const stage = useRef<Konva.Stage>(null),
    [previewFailed, setPreviewFailed] = useState(false),
    [format, fileType] = useState("png"),
    [edge, setEdge] = useState("0"),
    [effect, setEffect] = useState("Light sweep"),
    [rendering, render] = useState(false);
  const past = useRef<Project[]>([]),
    future = useRef<Project[]>([]),
    last = useRef(0);
  const s = p.style,
    idx = p.grid ? slot : 0,
    m = p.films[idx],
    size = sizes[s.size];
  const sections = {
    Film: ["Details", "Artwork", "Diary"],
    Layout: p.grid
      ? ["Canvas", "Backdrop"]
      : ["Templates", "Canvas", "Framing"],
    Style: ["Colors", "Fonts", "Effects"],
    Text: p.grid
      ? ["Recap", "Visibility"]
      : ["Details", "Review", "Visibility"],
    Layers: ["Position", "Appearance", "Options"],
  }[tab];
  const [section, selectSection] = useState("");
  const activeSection = sections.includes(section) ? section : sections[0];
  const shown = (name: string) => !mobile || activeSection === name;
  function go(next: Tab) {
    setTab(next);
    selectSection("");
  }
  const templateStrip = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!collapsed) panel.current?.scrollTo({ top: 0 });
  }, [collapsed, activeSection, tab]);
  const selectedStyle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    selectedStyle.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [s.template, collapsed, mobile, p.grid]);
  const [loadingArt, setLoadingArt] = useState(false);
  const premiere = !p.grid && s.template === "Premiere";
  const logo = filmLogo(m, s.template);
  const canLoadArt =
    !m.galleryLoaded && (/^\d+$/.test(m.id) || (!m.id && !!m.title));
  // Render search artwork immediately. Late responses must preserve edits,
  // including uploaded artwork, and never change another film or grid slot.
  // A display title edit doesn't change which catalog ID we are loading.
  const lookupTitle = m.id ? "" : m.title;
  useEffect(() => {
    if (p.grid || !m.needsDetails) return;
    let cancelled = false;
    async function resolveDetails() {
      const fromDiary = !!m.date || !m.id;
      let details = await enrich(m, fromDiary);
      if (details === m && !cancelled) {
        // A burst of searches may temporarily take priority over credits.
        await new Promise((resolve) => setTimeout(resolve, 3000));
        if (!cancelled) details = await enrich(m, fromDiary);
      }
      return details;
    }
    resolveDetails().then((details) => {
      if (cancelled) return;
      update((current) => {
        const f = current.films[0];
        if (
          current.grid ||
          !f.needsDetails ||
          f.id !== m.id ||
          f.type !== m.type ||
          (!m.id && f.title !== m.title) ||
          f.link !== m.link
        )
          return current;
        const next = {
          ...f,
          needsDetails: false,
          id: details.id || f.id,
          director:
            f.director === m.director
              ? details.director || f.director
              : f.director,
          runtime:
            f.runtime === m.runtime ? details.runtime || f.runtime : f.runtime,
          still: f.still || details.still,
          poster:
            m.date && f.poster === m.poster
              ? details.poster || f.poster
              : f.poster || details.poster,
          stills: [
            ...new Set([...(f.stills ?? []), ...(details.stills ?? [])]),
          ],
          posters: [
            ...new Set([...(f.posters ?? []), ...(details.posters ?? [])]),
          ],
          logos: [...new Set([...(f.logos ?? []), ...(details.logos ?? [])])],
          languages: { ...details.languages, ...f.languages },
        };
        return { ...current, films: [next, ...current.films.slice(1)] };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [p.grid, m.needsDetails, m.id, m.type, m.link, lookupTitle]);
  async function moreArt(automatic = false) {
    if (!canLoadArt || loadingArt) return;
    setLoadingArt(true);
    try {
      const result = await loadGallery(m);
      if (!result.id) throw Error("Film unavailable");
      update((current) => {
        const f = current.films[idx];
        if (
          f.id !== m.id ||
          f.type !== m.type ||
          (!m.id && f.title !== m.title)
        )
          return current;
        const films = [...current.films];
        const merge = (a: string[], b: string[]) => [...new Set([...a, ...b])];
        films[idx] = {
          ...f,
          id: result.id,
          still: f.still || result.still || result.stills[0] || "",
          posters: merge(f.posters, result.posters),
          stills: merge(f.stills, result.stills),
          logos: merge(f.logos, result.logos),
          languages: { ...f.languages, ...result.languages },
          galleryLoaded: true,
        };
        return { ...current, films };
      });
    } catch {
      say(
        automatic
          ? "Logo unavailable. Using title text."
          : "More artwork is temporarily unavailable. Try again shortly.",
      );
    } finally {
      setLoadingArt(false);
    }
  }
  // Fetch the gallery once per film, leaving manual retries available on failure.
  const attempted = useRef("");
  const wantsLogo =
    ready &&
    premiere &&
    s.show.title &&
    !logo &&
    !m.preferText &&
    canLoadArt &&
    !!m.id;
  const galleryKey = m.type + ":" + (m.id || m.title);
  useEffect(() => {
    if (!wantsLogo) {
      attempted.current = "";
    } else if (!loadingArt && attempted.current !== galleryKey) {
      attempted.current = galleryKey;
      void moreArt(true);
    }
  }, [wantsLogo, galleryKey, loadingArt]);
  const artworkNote =
    wantsLogo && (loadingArt || attempted.current !== galleryKey)
      ? "Loading film logo…"
      : note;
  const layers: Partial<Record<Part, string>> = p.grid
    ? {
        grid: "Film grid",
        heading: "Heading",
        header: "Subheading",
        credit: "Username",
      }
    : {
        ...(usesPoster(s.template) && m.poster ? { poster: "Poster" } : {}),
        ...(logo ? { logo: "Logo" } : { title: "Title" }),
        meta: "Film details",
        rating: "Rating",
        badges: "Date & badges",
        review: "Review",
        ...(!premiere && { header: "Top label" }),
        credit: "Username",
      };
  const editingLayers = tab === "Layers" && !collapsed;
  const current = editingLayers && part && layers[part] ? part : undefined;
  const placement = (current && s.parts?.[current]) || {};
  function adjust(v: Placement, merge = false) {
    if (!current) return;
    patch({ parts: { ...s.parts, [current]: { ...placement, ...v } } }, merge);
  }
  const video = format === "webm",
    out = resolution(size[0], size[1], video ? "0" : edge);
  const handle = member.handle;
  const guest = member.owner === guestOwner;
  const username = designUsername(member);
  const [suggestion, recommend] = useState<MonthLog>();
  const pendingStory = useRef<{
    user: string;
    promise: Promise<MonthLog>;
  } | null>(null);
  useEffect(() => {
    recommend(undefined);
    if (!handle) return;
    const controller = new AbortController();
    let checked = 0;
    function refresh() {
      if (Date.now() - checked < 5 * 60_000) return;
      checked = Date.now();
      const promise = monthLog(handle, "", controller.signal, guest);
      pendingStory.current = { user: handle, promise };
      promise
        .then((log) => {
          if (!controller.signal.aborted)
            recommend(log.films.length ? log : undefined);
        })
        .catch(() => {}) // A later open can retry.
        .finally(() => {
          if (pendingStory.current?.promise === promise)
            pendingStory.current = null;
        });
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      pendingStory.current = null;
      window.removeEventListener("focus", refresh);
    };
  }, [handle, guest]);
  const recommended = suggestion?.user === handle ? suggestion : undefined;
  const inLibrary = modal === "projects";

  const latestId = useRef(0);
  const close = () => {
    latestId.current++;
    open(null);
  };
  async function latest() {
    const id = ++latestId.current;
    open("latest");
    try {
      const [entry] = await flow.read();
      if (id !== latestId.current) return;
      if (!entry) throw Error("No recent diary entries found.");
      const movie = await flow.details(entry);
      if (id !== latestId.current) return;
      change({
        grid: false,
        films: [{ ...movie, user: username }, blank, blank, blank],
        gridBackground: undefined,
        credit: username,
        usernameOnly: true,
        style: premiere
          ? { ...s, ...positions }
          : {
              ...initialStyle,
              size: s.size,
              template: movie.poster && movie.still ? "Classic" : "Cinema",
            },
      });
      focusSlot(0);
      choose(movie.still ? "still" : "poster");
      go("Film");
      say("Latest poster ready" + " · " + movie.title);
    } catch (e) {
      if (id === latestId.current) say((e as Error).message);
    } finally {
      if (id === latestId.current) close();
    }
  }
  useEffect(() => {
    let active = true;
    Promise.all([
      openDraft(
        member.owner,
        id,
        checked?.id === id && Date.now() - checked.at < 5000
          ? checked.revision
          : undefined,
      ),
      get("styles:" + member.owner),
    ])
      .then(([data, stored]) => {
        if (!active) return;
        if (!data && id !== "default") {
          unavailable(true);
          return;
        }
        const savedStyles = stored ?? data?.styles;
        if (data?.project) {
          const initial = {
            ...data.project,
            style: restoreStyle(data.project.style, data.version),
          };
          if ((guest && data.thumb) || data.revision || data.pending)
            restored.current = initial;
          update(initial);
          if (data.project.grid || !data.project.films[0].still)
            choose("poster");
        }
        if (savedStyles)
          styles(
            Object.fromEntries(
              Object.entries(savedStyles as Record<string, Style>).map(
                ([k, v]) => [k, stylePreset(v)],
              ),
            ),
          );
      })
      .catch(() => {
        if (active) unavailable(true);
      })
      .finally(() => {
        if (active) init(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!ready || missing) return;
    set("styles:" + member.owner, presets).catch(() =>
      say("Unable to save presets."),
    );
  }, [presets, ready, missing, member.owner]);
  // Client navigation unmounts the editor without a pagehide event.
  const flush = useRef<() => Promise<void>>(async () => {});
  const waitingForDetails = useRef(false);
  useEffect(
    () => () => {
      void flush.current().catch(() => {});
    },
    [],
  );
  function leave(href: string) {
    // Commit the latest keystroke before another screen can read this draft.
    void flush.current().then(
      () => navigate(href),
      () => say("Save failed. Please try again."),
    );
  }
  // Read the latest artwork state at save time. Finishing an image request
  // should never turn an unchanged draft into a new edit.
  const draftThumbnail = useEffectEvent((project: Project) => {
    if (
      p !== project ||
      (!p.grid && p.films[0].needsDetails) ||
      artworkNote.startsWith("Loading") ||
      artworkNote.includes("unavailable")
    )
      return;
    try {
      return stage.current?.getLayers()[0]?.toDataURL({
        pixelRatio: 0.12,
        mimeType: "image/jpeg",
        quality: 0.8,
      });
    } catch {
      // A canvas allocation failure must not prevent saving the project.
      return undefined;
    }
  });
  useEffect(() => {
    if (!ready || missing) return;
    let active = true;
    if (restored.current !== p) restored.current = null;
    let local: Promise<void> | undefined;
    saveStatus("Saving…");
    function persist() {
      return (local ??= (
        restored.current === p
          ? Promise.resolve()
          : saveLocal(member.owner, id, true, {
              version: 2,
              project: p,
              thumb: draftThumbnail(p),
              modified: Date.now(),
            })
      )
        .then(() => {
          if (active) saveStatus("Saved locally");
        })
        .catch(() => {
          if (active) {
            saveStatus("Save failed");
            say("Draft could not be saved on this device.");
          }
          throw Error("Local save failed");
        }));
    }
    const write = () => {
      void persist().catch(() => {});
    };
    const upload = async () => {
      try {
        await persist();
      } catch {
        return;
      }
      try {
        await syncItem(member.owner, id, true);
        if (active) saveStatus("Saved to cloud");
      } catch (error) {
        if (active) {
          saveStatus("Saved locally");
          say(syncWarning(error));
        }
      }
    };
    flush.current = persist;
    const timer = setTimeout(write, 220);
    // Send a new draft as soon as its metadata is ready. If the catalog
    // stalls, the usual debounce still saves the partially loaded draft.
    const resolving = !p.grid && !!p.films[0].needsDetails;
    const readyToSync =
      !resolving && (restored.current === p || waitingForDetails.current);
    waitingForDetails.current = resolving;
    const cloud = guest
      ? undefined
      : setTimeout(upload, readyToSync ? 0 : 1100);
    window.addEventListener("pagehide", write);
    if (!guest) window.addEventListener("online", upload);
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(cloud);
      window.removeEventListener("pagehide", write);
      window.removeEventListener("online", upload);
    };
  }, [p, ready, missing, id, member.owner]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => say(""), 3000);
    return () => clearTimeout(id);
  }, [toast]);
  const change = useCallback(
    (v: Partial<Project>, merge = false) => {
      if (!merge || Date.now() - last.current > 450) {
        past.current = [...past.current.slice(-39), p];
      }
      last.current = merge ? Date.now() : 0;
      future.current = [];
      update({ ...p, ...v });
    },
    [p],
  );
  function history(redo = false) {
    const a = redo ? future : past,
      b = redo ? past : future,
      previous = a.current.pop();
    if (previous) {
      b.current.push(p);
      if (previous.grid !== p.grid) {
        focusSlot(0);
        choose(previous.grid ? "poster" : "still");
      }
      update(previous);
      last.current = 0;
    }
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!modal && !e.defaultPrevented && e.key === "Escape") {
        setPart(undefined);
      }
      if (
        !modal &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)
      ) {
        e.preventDefault();
        history(e.shiftKey);
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  const patch = useCallback(
    (v: Partial<Style>, merge = false) =>
      change({ style: { ...s, ...v } }, merge),
    [change, s],
  );
  const film = (v: Partial<Film>, merge = false) =>
    change(
      {
        films: p.films.map((item, i) => (idx === i ? { ...item, ...v } : item)),
      },
      merge,
    );
  function pick(films: Film[], label?: string) {
    if (modal === "match") {
      const { user, date, liked, rewatch, rating, review, link, views } = m;
      film({
        ...films[0],
        user,
        date,
        liked,
        rewatch,
        rating,
        review,
        link,
        views,
      });
      close();
      return;
    }
    if (films.length === 4) {
      change({
        grid: true,
        films,
        heading: label || "Recent watches",
        credit: username,
        usernameOnly: true,
        style: { ...s, ...positions },
      });
      focusSlot(0);
      choose("poster");
    } else {
      change({
        films: p.films.map((f, i) =>
          i === idx ? { ...films[0], user: username } : f,
        ),
        style: { ...s, ...positions },
      });
      choose(p.grid || !films[0].still ? "poster" : "still");
    }
    close();
  }
  const loadingArtwork = artworkNote.startsWith("Loading");
  // Late catalog details can update the project while the dialog is open.
  // Refresh after Konva commits the new layer, including any decoded artwork.
  const paintPreview = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return;
      let image: HTMLCanvasElement | undefined;
      try {
        image = stage.current?.getLayers()[0]?.toCanvas({ pixelRatio: 1 });
        if (!image?.width || !image.height) throw Error("Empty preview");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        if (!context || context.isContextLost?.()) throw Error("No canvas");
        context.drawImage(image, 0, 0);
        return () => Util.releaseCanvas(canvas);
      } catch {
        Util.releaseCanvas(canvas);
        setPreviewFailed(true);
      } finally {
        if (image) Util.releaseCanvas(image);
      }
    },
    [p],
  );
  function preview(target: "preview" | "export") {
    if (!stage.current || loadingArtwork)
      return say("Please wait for the artwork.");
    if (target === "export" && p.grid && p.films.some((f) => !f.title))
      return say("Choose a film for each slot before exporting.");
    setPreviewFailed(false);
    open(target);
  }
  function applyArt(key: Media, url: string, upload = false) {
    const extra = upload
      ? { [key + "s"]: [url, ...m[(key + "s") as "stills"]] }
      : {};
    change({
      films: p.films.map((item, i) =>
        i === idx
          ? {
              ...m,
              ...extra,
              [key]: url,
              ...(key === "logo" && { preferText: false }),
            }
          : item,
      ),
      style: {
        ...s,
        ...(!p.grid && (key === "poster" || key === "logo")
          ? {
              parts: {
                ...s.parts,
                [key]: { ...s.parts?.[key], hidden: false },
              },
              ...(key === "logo" ? { show: { ...s.show, title: true } } : {}),
            }
          : {}),
        ...(key === "poster" && !p.grid && !usesPoster(s.template)
          ? { template: "Classic" }
          : {}),
      },
    });
    close();
  }
  function upload(file: File, background = false) {
    if (
      file.size > 10e6 ||
      !["image/png", "image/jpeg", "image/webp"].includes(file.type)
    )
      return say("Use a JPG, PNG or WebP up to 10 MB.");
    const reader = new FileReader();
    reader.onload = async () => {
      const img = Util.createImageElement();
      img.src = String(reader.result);
      try {
        await img.decode();
        if (background) change({ gridBackground: img.src });
        else applyArt(mode, img.src, true);
      } catch {
        say("Unable to read the image.");
      }
    };
    reader.readAsDataURL(file);
  }
  async function colors() {
    const img = Util.createImageElement();
    img.src = art(m.still || m.poster);
    try {
      await img.decode();
      const c = Util.createCanvasElement().getContext("2d")!;
      c.drawImage(img, 0, 0, 32, 32);
      const pixels = c.getImageData(0, 0, 32, 32).data;
      let best = -1,
        rgb = [255, 180, 100];
      for (let i = 0; i < pixels.length; i += 4) {
        const a = Array.from(pixels.slice(i, i + 3));
        const score =
          Math.max(...a) -
          Math.min(...a) -
          Math.abs(a.reduce((v, n) => v + n, 0) - 410) * 0.32;
        if (score > best) {
          best = score;
          rgb = a;
        }
      }
      const hex = (f: number, b: number) =>
        "#" +
        rgb
          .map((x) =>
            Math.round(x * f + b)
              .toString(16)
              .padStart(2, "0"),
          )
          .join("");
      patch({
        base: hex(0.12, 5),
        accent: hex(0.65, 89),
        color: hex(0.08, 234),
      });
      say("Palette matched to artwork");
    } catch {
      say("Select artwork first.");
    }
  }
  const list = m[(mode + "s") as "stills" | "posters" | "logos"];
  const selectedArt =
    mode === "poster" && !p.grid && !usesPoster(s.template)
      ? ""
      : mode === "logo"
        ? logo
        : m[mode];
  useEffect(() => {
    const row = templateStrip.current;
    if (!row || collapsed) return;
    const active = row.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!active) {
      row.scrollLeft = 0;
      return;
    }
    const bounds = row.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.left < bounds.left + 3 || item.right > bounds.right - 3)
      row.scrollLeft +=
        item.left - bounds.left - (bounds.width - item.width) / 2;
  }, [tab, collapsed, activeSection, mobile, s.template]);
  function gallery(all: boolean) {
    const items = list
      .map((url, index) => ({ url, index }))
      .filter(
        (item) =>
          !all || filter === "all" || m.languages?.[item.url] === filter,
      );
    const visible = all ? items : items.slice(0, 6);
    const active = items.find((item) => item.url === selectedArt);
    if (!all && active && active.index >= 6) visible[5] = active;
    return (
      <>
        {all && list.some((url) => m.languages?.[url]) && (
          <Select
            aria-label="Artwork language"
            value={filter}
            onChange={(v) => filterBy(v || "all")}
            data={[
              { value: "all", label: "All artwork" },
              ...Array.from(
                new Set(
                  list
                    .map((url) => m.languages?.[url])
                    .filter((v): v is string => !!v),
                ),
              )
                .sort()
                .map((value) => ({
                  value,
                  label:
                    value === "textless"
                      ? "Textless"
                      : new Intl.DisplayNames(["en"], {
                          type: "language",
                        }).of(value) || value,
                })),
            ]}
          />
        )}
        <Box className={"gallery " + mode + (all ? " expanded" : "")}>
          {visible.map(({ url, index }) => (
            <Button
              key={index}
              aria-label={media[mode] + " " + (index + 1)}
              aria-pressed={selectedArt === url}
              onClick={() => applyArt(mode, url)}
            >
              <Image
                src={selectedArt === url ? art(url) : thumbnail(url)}
                loading="lazy"
                alt=""
              />
              {selectedArt === url && (
                <Box component="span">
                  <Check />
                </Box>
              )}
            </Button>
          ))}
        </Box>
      </>
    );
  }
  const range = (
    key:
      | "zoom"
      | "scale"
      | "posterScale"
      | "dark"
      | "grain"
      | "shadow"
      | "grade"
      | "blur"
      | "vignette"
      | "reviewSize",
    label: string,
    min: number,
    max: number,
    mult = 1,
    unit = "%",
  ) => (
    <Range
      label={label}
      min={min}
      max={max}
      value={Math.round({ ...premiereEffects, ...s }[key] * mult)}
      unit={unit}
      update={(v) => patch({ [key]: v / mult }, true)}
    />
  );
  const clear = () => {
    change({ ...compose(member, demo), gridBackground: undefined });
    focusSlot(0);
    go("Film");
    choose("still");
    close();
  };
  if (missing)
    return (
      <Box className="boot">
        <SectionLink href="/library">
          Couldn’t open this draft. Return to library
        </SectionLink>
      </Box>
    );
  if (!ready) return <Box className="boot">Filmstrip</Box>;
  const artworkUpload = (
    <UploadButton
      className="upload"
      accept="image/jpeg,image/png,image/webp"
      onFile={upload}
    >
      Upload
    </UploadButton>
  );
  const exportPreview = (
    <canvas
      ref={paintPreview}
      className="exportPic"
      role="img"
      aria-label="Export preview"
    />
  );
  const diaryActions = (
    <div className="diaryTools">
      <Button
        className="import"
        aria-label={handle ? "Browse diary" : "Import from Letterboxd"}
        onClick={() => open("import")}
      >
        <Image src={letterboxdMark} alt="" width={28} />
        {mobile
          ? handle
            ? "Browse diary"
            : "Import from Letterboxd"
          : handle
            ? "Browse diary"
            : "Import diary"}
      </Button>
      {handle ? (
        <Button
          aria-label="Replace with latest film"
          title="Replace with latest film"
          onClick={latest}
        >
          <FilmIcon />
          Latest film
        </Button>
      ) : (
        <Button
          aria-label="Link Letterboxd"
          onClick={() => leave("/settings#letterboxd")}
        >
          <UserRound />
          {mobile ? "Link Letterboxd" : "Link diary"}
        </Button>
      )}
      <Button aria-label="Monthly Story" onClick={() => open("monthly")}>
        {(!recommended || mobile) && <CalendarDays />}
        {recommended && mobile ? "Suggested story" : "Monthly story"}
        {recommended && (
          <small>
            {monthName(recommended.month, false)}
            {mobile &&
              ` · ${recommended.films.length} ${recommended.films.length === 1 ? "watch" : "watches"}`}
          </small>
        )}
      </Button>
    </div>
  );
  const templateOptions = (all: boolean) => (
    <div
      ref={all ? undefined : templateStrip}
      className={all ? "templatePicker" : "layouts templateStrip"}
    >
      {templates.map((t) => (
        <Button
          key={t}
          aria-pressed={s.template === t}
          onClick={() => {
            if (s.template !== t) patch(templateStyle(s, t));
            if (all) close();
          }}
        >
          <img
            loading="lazy"
            src={"/templates/" + t.toLowerCase() + ".webp"}
            alt=""
          />
          {t}
        </Button>
      ))}
    </div>
  );
  const historyActions = (
    <>
      <Button
        className="icon historyAction"
        aria-label="Undo"
        disabled={!past.current.length}
        onClick={() => history()}
      >
        <Undo2 />
        {mobile && <span>Undo</span>}
      </Button>
      <Button
        className="icon historyAction"
        aria-label="Redo"
        disabled={!future.current.length}
        onClick={() => history(true)}
      >
        <Redo2 />
        {mobile && <span>Redo</span>}
      </Button>
    </>
  );
  return (
    <Box className="studio" data-collapsed={collapsed}>
      <Box
        component="header"
        className="topbar"
        onPointerDown={() => setPart(undefined)}
      >
        <SectionLink
          href="/dashboard"
          onNavigate={(event) => {
            event.preventDefault();
            leave("/dashboard");
          }}
          aria-label="Filmstrip dashboard"
          className="brand"
        >
          {mobile ? (
            <ArrowLeft />
          ) : (
            <>
              <Image src="/filmstrip.svg" alt="" width={30} height={28} />
              Filmstrip
            </>
          )}
        </SectionLink>
        <Box component="i" />
        <Box component="span" className="subtitle">
          {p.grid ? p.heading : m.title || "Poster Studio"}
        </Box>
        <Box className="spacer" />
        {!mobile && (
          <Button
            aria-label="Projects"
            className="action projects"
            onClick={() => open("projects")}
          >
            <FolderOpen />
            <Box component="span">Projects</Box>
          </Button>
        )}
        <Box component="small" className="saved" role="status" title={saved}>
          {mobile ? (
            <>
              {saved === "Saved to cloud" ? (
                <CloudCheck />
              ) : saved === "Saved locally" ? (
                <Check />
              ) : saved === "Save failed" ? (
                <CircleAlert />
              ) : (
                <LoaderCircle />
              )}
              <span className="sr-only">{saved}</span>
              <span aria-hidden="true">
                {saved.startsWith("Saved") ? "Saved" : saved}
              </span>
            </>
          ) : (
            <>
              {saved.startsWith("Saved") && <Check />} {saved}
            </>
          )}
        </Box>
        {historyActions}
        <Button
          aria-label="Project options"
          className="icon"
          onClick={() => open("more")}
        >
          <MoreHorizontal />
          {mobile && <span>Options</span>}
        </Button>
        <Box component="i" />
        <Button
          className="action preview"
          aria-label="Preview"
          onClick={() => preview("preview")}
        >
          <Eye />
          <Box component="span">Preview</Box>
        </Button>
        <Button className="primary" onClick={() => preview("export")}>
          <Download />
          Export
        </Button>
      </Box>
      <Workspace
        active={current}
        select={editingLayers ? setPart : undefined}
        p={p}
        stage={stage}
        patch={patch}
        historyActions={mobile ? historyActions : undefined}
        finish={
          mobile && !collapsed
            ? () => {
                setPart(undefined);
                collapse(true);
              }
            : undefined
        }
        preview={() => preview("preview")}
        note={artworkNote}
        setNote={setNote}
      />
      <Box component="aside">
        {mobile && collapsed && !p.grid && (
          <div
            className="styleStrip"
            role="group"
            aria-label="Quick poster styles"
          >
            {templates.map((t) => (
              <Button
                key={t}
                ref={s.template === t ? selectedStyle : undefined}
                aria-pressed={s.template === t}
                onClick={() => {
                  if (s.template !== t) patch(templateStyle(s, t));
                }}
              >
                <img
                  loading="lazy"
                  alt=""
                  src={"/templates/" + t.toLowerCase() + ".webp"}
                />
                {t}
              </Button>
            ))}
          </div>
        )}
        <Box
          component="nav"
          aria-label="Editor tools"
          onKeyDown={(event) => {
            const buttons = Array.from(
              event.currentTarget.querySelectorAll("button"),
            );
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            if (index < 0) return;
            const next = {
              ArrowRight: index + 1,
              ArrowDown: index + 1,
              ArrowLeft: index - 1,
              ArrowUp: index - 1,
              Home: 0,
              End: buttons.length - 1,
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            buttons[(next + buttons.length) % buttons.length].focus();
          }}
        >
          {(Object.keys(tabs) as Tab[]).map((key) => {
            const active = key === tab;
            const Icon = tabs[key];
            return (
              <Button
                key={key}
                aria-pressed={active && !collapsed}
                aria-controls="tool-panel"
                aria-expanded={active && !collapsed}
                tabIndex={active ? 0 : -1}
                onClick={() => {
                  if (key === "Layers" && !editingLayers) {
                    setPart(
                      layers.title ? "title" : (Object.keys(layers)[0] as Part),
                    );
                  } else {
                    setPart(undefined);
                  }
                  collapse(mobile && active && !collapsed);
                  if (!active) go(key);
                }}
              >
                <Icon />
                {key}
              </Button>
            );
          })}
        </Box>
        <Box
          className="panel"
          id="tool-panel"
          data-tool={tab}
          key={tab}
          ref={panel}
        >
          <Box className="toolHeading">{tab}</Box>
          {mobile && (
            <div
              className="toolSections"
              role="group"
              aria-label={tab + " tools"}
            >
              {sections.map((name) => (
                <Button
                  key={name}
                  aria-pressed={activeSection === name}
                  onClick={() => selectSection(name)}
                >
                  {name}
                </Button>
              ))}
            </div>
          )}
          {tab === "Film" && (
            <>
              {shown("Details") && (
                <>
                  <Box className="segment">
                    <Button
                      aria-pressed={!p.grid}
                      onClick={() => {
                        change({ grid: false });
                        focusSlot(0);
                        choose("still");
                      }}
                    >
                      <RectangleVertical />
                      Single film
                    </Button>
                    <Button
                      aria-pressed={p.grid}
                      onClick={() => {
                        change({ grid: true });
                        choose("poster");
                      }}
                    >
                      <Grid2X2 />
                      4-film grid
                    </Button>
                  </Box>
                  {p.grid && (
                    <Box className="slots">
                      {p.films.map((f, i) => (
                        <Button
                          key={i}
                          aria-pressed={idx === i}
                          aria-label={
                            f.title
                              ? `Film ${i + 1}: ${f.title}`
                              : `Add film ${i + 1}`
                          }
                          onClick={() => {
                            focusSlot(i);
                            if (!f.title) open("search");
                          }}
                        >
                          {f.poster ? (
                            <Image alt={f.title} src={art(f.poster)} />
                          ) : (
                            f.title || "＋ " + (i + 1)
                          )}
                        </Button>
                      ))}
                      <Button
                        aria-label="Swap with next slot"
                        onClick={() => {
                          let films = p.films.slice();
                          let next = (idx + 1) % 4;
                          [films[idx], films[next]] = [films[next], films[idx]];
                          change({ films });
                          focusSlot(next);
                        }}
                      >
                        <ArrowLeftRight />
                      </Button>
                    </Box>
                  )}
                  <Box className="selected">
                    {!mobile && m.still && (
                      <img
                        className="filmScene"
                        src={thumbnail(m.still)}
                        alt=""
                      />
                    )}
                    {mobile && p.grid ? null : m.poster ? (
                      <Image src={art(m.poster)} alt={m.title + " poster"} />
                    ) : (
                      <FilmIcon />
                    )}
                    <div
                      className="filmTitle"
                      title={[m.title, m.year, m.director]
                        .filter(Boolean)
                        .join(" · ")}
                    >
                      <Title order={2}>{m.title || "Choose a film"}</Title>
                      <p>
                        {[m.year, duration(m.runtime)]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {!mobile && m.director && <p>{m.director}</p>}
                    </div>
                    <Button
                      className="search"
                      aria-label={m.title ? "Change film" : "Find a film"}
                      onClick={() => open("search")}
                    >
                      <Search />
                      {m.title ? "Change" : "Search"}
                    </Button>
                  </Box>
                  <Box className="row rating">
                    {mobile || touch ? (
                      <Box
                        className="ratingStepper"
                        role="group"
                        aria-label="Film rating"
                      >
                        <Button
                          className="icon"
                          aria-label="Decrease rating"
                          disabled={!m.rating}
                          onClick={() =>
                            film({ rating: Math.max(0, m.rating - 0.5) })
                          }
                        >
                          <Minus />
                        </Button>
                        <output aria-label="Rating out of five">
                          <Star />
                          {m.rating ? m.rating.toFixed(1) : "—"}
                        </output>
                        <Button
                          className="icon"
                          aria-label="Increase rating"
                          disabled={m.rating >= 5}
                          onClick={() =>
                            film({ rating: Math.min(5, (m.rating || 0) + 0.5) })
                          }
                        >
                          <Plus />
                        </Button>
                      </Box>
                    ) : (
                      <Rating
                        value={m.rating}
                        change={(v) => film({ rating: v })}
                      />
                    )}
                    <Box className="row">
                      <Button
                        className="icon heart"
                        aria-label="Like"
                        aria-pressed={m.liked}
                        onClick={() => film({ liked: !m.liked })}
                      >
                        <Heart />
                        {mobile && <span>Like</span>}
                      </Button>
                      <Button
                        className="icon"
                        aria-label="Rewatch"
                        aria-pressed={m.rewatch}
                        onClick={() => film({ rewatch: !m.rewatch })}
                      >
                        <Repeat2 />
                        {mobile && <span>Rewatch</span>}
                      </Button>
                    </Box>
                  </Box>
                  <div className="filmLinks">
                    <Button onClick={() => go("Text")}>
                      <Pencil />
                      Edit details
                    </Button>
                    {m.title && (
                      <Button
                        aria-label={
                          mobile
                            ? "Fix match and keep review"
                            : "Change film match"
                        }
                        onClick={() => open("match")}
                      >
                        <ArrowLeftRight />
                        Fix match
                      </Button>
                    )}
                  </div>
                </>
              )}
              {shown("Diary") && diaryActions}
              {shown("Artwork") && (
                <>
                  {!mobile && (
                    <Box className="row artworkTitle">
                      <Title order={3}>Artwork</Title>
                      {artworkUpload}
                    </Box>
                  )}
                  {!p.grid && (
                    <Box className="media">
                      {(Object.keys(media) as Media[]).map((k) => (
                        <Button
                          key={k}
                          aria-pressed={mode === k}
                          onClick={() => {
                            choose(k);
                            void moreArt();
                          }}
                        >
                          {media[k]}
                        </Button>
                      ))}
                    </Box>
                  )}
                  {mode === "logo" && logo && (
                    <Button
                      className="action"
                      onClick={() => film({ logo: "", preferText: true })}
                    >
                      Use title text
                    </Button>
                  )}
                  {list.length > 0 && gallery(false)}
                  {(list.length > 0 || mobile) && (
                    <div className="artworkActions">
                      {list.length > 0 && (
                        <Button
                          className="viewArtwork"
                          aria-label={`View all ${list.length} ${media[mode].toLowerCase()}`}
                          onClick={() => {
                            filterBy("all");
                            open("gallery");
                          }}
                        >
                          <Grid2X2 />
                          View all ({list.length})
                        </Button>
                      )}
                      {mobile && artworkUpload}
                    </div>
                  )}
                  {canLoadArt && (
                    <Button
                      className="all"
                      disabled={loadingArt}
                      onClick={() => moreArt()}
                    >
                      {loadingArt ? "Loading artwork…" : "Load more artwork"}
                    </Button>
                  )}
                  {!list.length && !canLoadArt && (
                    <Text className="hint">
                      No {media[mode].toLowerCase()} available. Upload your own
                      image.
                    </Text>
                  )}
                </>
              )}
            </>
          )}

          {tab === "Layout" && (
            <>
              {shown("Canvas") && (
                <>
                  <Title order={3}>Canvas size</Title>
                  <Box className="layouts sizes">
                    {Object.entries(sizes).map(([k, v]) => (
                      <Button
                        aria-pressed={s.size === k}
                        key={k}
                        onClick={() =>
                          patch({ size: k as Style["size"], ...positions })
                        }
                      >
                        <Box
                          component="span"
                          style={{ aspectRatio: v[0] / v[1], height: 26 }}
                        />
                        <strong>{k}</strong>
                        <small>{v[2]}</small>
                      </Button>
                    ))}
                  </Box>
                </>
              )}
              {p.grid ? (
                shown("Backdrop") && (
                  <>
                    <Title order={3}>Recap backdrop</Title>
                    <UploadButton
                      className="action"
                      accept="image/jpeg,image/png,image/webp"
                      onFile={(file) => upload(file, true)}
                    >
                      Upload backdrop
                    </UploadButton>
                    {m.still && (
                      <Button
                        className="action"
                        onClick={() => change({ gridBackground: m.still })}
                      >
                        Use selected film backdrop
                      </Button>
                    )}
                    {p.gridBackground && (
                      <>
                        {range("zoom", "Background zoom", 100, 260, 100)}
                        <Button
                          className="subtle"
                          onClick={() => change({ gridBackground: "" })}
                        >
                          Remove backdrop
                        </Button>
                      </>
                    )}
                    <Text className="hint">
                      Wide displays four films in a row. Other formats use two
                      rows of two. Edit headings in Text.
                    </Text>
                  </>
                )
              ) : (
                <>
                  {shown("Templates") && (
                    <>
                      <Box className="row">
                        <Title order={3}>
                          {mobile ? s.template : "Templates"}
                        </Title>
                        <Button
                          className="subtle"
                          onClick={() => open("templates")}
                        >
                          <Grid2X2 />
                          View all ({templates.length})
                        </Button>
                      </Box>
                      {templateOptions(false)}
                    </>
                  )}
                  {shown("Framing") && (
                    <>
                      <Box className="row">
                        {mobile ? (
                          <Text className="hint">
                            Drag the image or title on the poster.
                          </Text>
                        ) : (
                          <Title order={3}>Framing</Title>
                        )}
                        <Button
                          className="subtle"
                          onClick={() => patch({ ...positions, scale: 1 })}
                        >
                          <RotateCcw />
                          Reset
                        </Button>
                      </Box>
                      {!mobile && (
                        <Text className="hint">
                          Drag the image or title block directly on the canvas.
                        </Text>
                      )}
                      {range("zoom", "Background zoom", 100, 260, 100)}
                      <div className="framingSizes">
                        {usesPoster(s.template) &&
                          range("posterScale", "Poster size", 50, 140, 100)}
                        {range("scale", "Title size", 55, 100, 100)}
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}
          {tab === "Style" && (
            <>
              {shown("Colors") && (
                <>
                  <Box className="row">
                    <Title order={3}>Palette</Title>
                    <Button className="subtle" onClick={colors}>
                      <ImageIcon />
                      Match artwork
                    </Button>
                  </Box>
                  <Box className="colors">
                    {(["base", "color", "accent"] as const).map((k, i) => (
                      <ColorInput
                        key={k}
                        label={["Base", "Text", "Stars"][i]}
                        value={s[k]}
                        onChange={(color) => {
                          if (/^#[a-f0-9]{6}$/i.test(color))
                            patch({ [k]: color }, true);
                        }}
                      />
                    ))}
                  </Box>
                </>
              )}
              {shown("Fonts") && (
                <>
                  {!mobile && <Title order={3}>Title font</Title>}
                  <Box
                    className="layouts fontChoices"
                    role="group"
                    aria-label="Title font"
                  >
                    {fonts.map((f) => (
                      <Button
                        key={f}
                        style={{ fontFamily: f, fontSize: 18 }}
                        aria-pressed={s.font === f}
                        onClick={() => patch({ font: f })}
                      >
                        {f.replace(" Variable", "")}
                      </Button>
                    ))}
                  </Box>
                  {!p.grid && range("reviewSize", "Review text", 65, 150, 100)}
                </>
              )}
              {shown("Effects") && (
                <>
                  {!mobile && <Title order={3}>Effects</Title>}
                  <div className="effectControls">
                    {premiere && (
                      <>
                        {range("grade", "Color grade", 0, 100)}
                        {range("shadow", "Poster shadow", 0, 100)}
                      </>
                    )}
                    {(!p.grid || p.gridBackground) && (
                      <>
                        {range("dark", "Darkness", 0, 95)}
                        {range("blur", "Background blur", 0, 38, 1, "px")}
                      </>
                    )}
                    {range("vignette", "Vignette", 0, 100)}
                    {range("grain", "Grain", 0, 100)}
                  </div>
                </>
              )}
              {shown("Colors") && (
                <div className="presetActions">
                  <Button
                    className="action smallPreview"
                    onClick={() => preview("preview")}
                  >
                    <Eye />
                    Preview
                  </Button>
                  <Button className="action" onClick={() => open("presets")}>
                    <Bookmark />
                    Style presets
                  </Button>
                  <Button
                    className="subtle"
                    onClick={() =>
                      patch(
                        stylePreset(templateStyle(initialStyle, s.template)),
                      )
                    }
                  >
                    <RotateCcw />
                    Reset style
                  </Button>
                </div>
              )}
            </>
          )}
          {tab === "Layers" && (
            <>
              <Box className="row">
                {mobile ? (
                  <Select
                    aria-label="Selected layer"
                    value={current ?? "none"}
                    data={[
                      { value: "none", label: "No layer selected" },
                      ...Object.entries(layers).map(([value, label]) => ({
                        value,
                        label,
                      })),
                    ]}
                    onChange={(id) =>
                      setPart(id === "none" ? undefined : (id as Part))
                    }
                  />
                ) : (
                  <Title order={3}>Selected layer</Title>
                )}
                {current && (
                  <Button
                    className="subtle"
                    onClick={() =>
                      patch({ parts: { ...s.parts, [current]: {} } })
                    }
                  >
                    <RotateCcw />
                    Reset layer
                  </Button>
                )}
              </Box>
              {!mobile && (
                <Box className="layerList">
                  {Object.entries(layers).map(([id, label]) => (
                    <Button
                      className="action"
                      key={id}
                      aria-pressed={id === current}
                      onClick={() =>
                        setPart(id === current ? undefined : (id as Part))
                      }
                    >
                      {label}
                    </Button>
                  ))}
                </Box>
              )}
              {current ? (
                <>
                  {shown("Position") && (
                    <>
                      <Range
                        label="Layer size"
                        min={10}
                        max={300}
                        value={Math.round((placement.scale || 1) * 100)}
                        unit="%"
                        update={(v) => adjust({ scale: v / 100 }, true)}
                      />
                      <div className="layerPosition">
                        {(["x", "y"] as const).map((axis, i) => (
                          <Range
                            key={axis}
                            label={axis.toUpperCase()}
                            min={-size[i]}
                            max={Number(size[i])}
                            value={placement[axis] || 0}
                            update={(v) => adjust({ [axis]: v }, true)}
                          />
                        ))}
                      </div>
                      {!mobile && (
                        <Text className="hint">
                          Drag on the canvas or resize with the corner handles.
                          Empty fields appear when filled in.
                        </Text>
                      )}
                    </>
                  )}
                  {shown("Appearance") && (
                    <>
                      <Box className="checks">
                        {(["hidden", "locked"] as const).map((k) => (
                          <Checkbox
                            key={k}
                            checked={!!placement[k]}
                            label={k === "hidden" ? "Hidden" : "Locked"}
                            onChange={() => adjust({ [k]: !placement[k] })}
                          />
                        ))}
                      </Box>
                      <div className="layerAppearance">
                        {!["logo", "poster", "rating"].includes(current) && (
                          <Select
                            label="Layer font"
                            data={fonts.map((value) => ({
                              value,
                              label: value.replace(" Variable", ""),
                            }))}
                            value={
                              placement.font ||
                              (["title", "heading"].includes(current)
                                ? s.font
                                : premiere &&
                                    ["credit", "badges"].includes(current)
                                  ? "Space Mono"
                                  : fonts[2])
                            }
                            onChange={(v) => adjust({ font: v || undefined })}
                          />
                        )}
                        {!["logo", "poster"].includes(current) && (
                          <ColorInput
                            label="Layer color"
                            value={
                              placement.color ||
                              (current === "rating" ? s.accent : s.color)
                            }
                            onChange={(color) => {
                              if (/^#[a-f0-9]{6}$/i.test(color))
                                adjust({ color }, true);
                            }}
                          />
                        )}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <Text className="hint">
                  Choose a layer above or select it on the poster to edit it.
                </Text>
              )}
              {shown("Options") && (
                <>
                  <Checkbox
                    checked={s.snap !== false}
                    label="Snap to guides"
                    onChange={() => patch({ snap: s.snap === false })}
                  />
                  <Checkbox
                    checked={!!s.auto}
                    label="Smart contrast and placement"
                    onChange={() => patch({ auto: !s.auto })}
                  />
                </>
              )}
            </>
          )}
          {tab === "Text" && (
            <>
              {shown(p.grid ? "Recap" : "Details") && (
                <>
                  <div className="metadataFields">
                    {p.grid && (
                      <>
                        {(["heading", "subheading", "credit"] as const).map(
                          (k) => (
                            <TextInput
                              key={k}
                              name={k}
                              label={
                                k === "credit"
                                  ? "Username"
                                  : k === "heading"
                                    ? "Heading"
                                    : "Subheading"
                              }
                              value={p[k]}
                              onChange={(e) =>
                                change({ [k]: e.target.value }, true)
                              }
                            />
                          ),
                        )}

                        {!mobile && <Title order={3}>Film {idx + 1}</Title>}
                      </>
                    )}
                    {!p.grid && !premiere && (
                      <TextInput
                        label="Top label"
                        name="topLabel"
                        placeholder="Optional"
                        maxLength={42}
                        value={s.label}
                        onChange={(e) => patch({ label: e.target.value }, true)}
                      />
                    )}
                    {(Object.keys(fields) as (keyof typeof fields)[])
                      .filter((k) =>
                        p.grid
                          ? k === "title"
                          : !mobile || !["user", "date"].includes(k),
                      )
                      .map((k) => (
                        <TextInput
                          key={k}
                          name={k}
                          label={
                            mobile && p.grid
                              ? `Film ${idx + 1} title`
                              : fields[k]
                          }
                          type={
                            k === "runtime"
                              ? "number"
                              : k === "date"
                                ? "date"
                                : "text"
                          }
                          value={m[k]}
                          onChange={(e) => film({ [k]: e.target.value }, true)}
                        />
                      ))}
                  </div>
                </>
              )}
              {!p.grid && shown("Review") && (
                <>
                  {mobile && (
                    <div className="metadataFields reviewFields">
                      <TextInput
                        label={fields.date}
                        type="date"
                        name="date"
                        value={m.date}
                        onChange={(e) => film({ date: e.target.value }, true)}
                      />
                      <TextInput
                        label={fields.user}
                        name="user"
                        value={m.user}
                        onChange={(e) => film({ user: e.target.value }, true)}
                      />
                    </div>
                  )}
                  <Textarea
                    label="Review"
                    placeholder="Write a few words…"
                    rows={4}
                    value={m.review}
                    onChange={(e) => film({ review: e.target.value }, true)}
                  />
                </>
              )}
              {shown("Visibility") && (
                <>
                  {!mobile && <Title order={3}>Visible elements</Title>}
                  <Box className="checks">
                    {(Object.keys(s.show) as (keyof Style["show"])[])
                      .filter((k) => !premiere || k !== "header")
                      .filter(
                        (k) => !p.grid || k === "rating" || k === "credit",
                      )
                      .map((k) => (
                        <Checkbox
                          key={k}
                          label={
                            k === "badges"
                              ? "Like & rewatch"
                              : k === "credit"
                                ? "Username"
                                : k === "header"
                                  ? "Top label"
                                  : k.charAt(0).toUpperCase() + k.slice(1)
                          }
                          checked={
                            premiere && k === "runtime"
                              ? !!s.premiereRuntime
                              : s.show[k]
                          }
                          onChange={() =>
                            premiere && k === "runtime"
                              ? patch({ premiereRuntime: !s.premiereRuntime })
                              : patch({ show: { ...s.show, [k]: !s.show[k] } })
                          }
                        />
                      ))}
                  </Box>
                </>
              )}
            </>
          )}
        </Box>
      </Box>
      {modal === "templates" && (
        <Modal title="Templates" close={close}>
          {templateOptions(true)}
        </Modal>
      )}
      {modal === "monthly" && (
        <Monthly
          handle={handle}
          initial={recommended}
          pending={() =>
            pendingStory.current?.user === handle
              ? pendingStory.current.promise
              : undefined
          }
          close={close}
        />
      )}
      {modal === "latest" && (
        <Modal title="Latest film" close={close}>
          <Text className="status">
            <LoaderCircle className="animate-spin" />
            Loading artwork… @{handle}
          </Text>
          <Button className="action" onClick={close}>
            Cancel
          </Button>
        </Modal>
      )}
      {inLibrary && (
        <Library
          owner={member.owner}
          saveOnly={mobile}
          p={p}
          stage={stage}
          ready={
            !artworkNote.startsWith("Loading") &&
            (!p.grid || p.films.every((f) => !!f.title))
          }
          close={close}
          load={(project) => {
            change({ ...project, gridBackground: project.gridBackground });
            focusSlot(0);
            choose(
              project.grid || !project.films[0].still ? "poster" : "still",
            );
            go("Film");
            close();
          }}
        />
      )}
      {(modal === "match" || modal === "import" || modal === "search") && (
        <Source
          flow={flow}
          handle={handle}
          diary={modal === "import"}
          pick={pick}
          close={close}
        />
      )}
      {modal === "gallery" && (
        <Modal title={media[mode]} close={close}>
          {gallery(true)}
        </Modal>
      )}
      {(modal === "preview" || modal === "export") && loadingArtwork && (
        <Modal title="Loading artwork" close={close}>
          <Text role="status">{artworkNote}</Text>
        </Modal>
      )}
      {(modal === "preview" || modal === "export") &&
        !loadingArtwork &&
        previewFailed && (
          <Modal title="Preview unavailable" close={close}>
            <Text role="alert">
              Couldn’t prepare this poster. Retry or choose different artwork.
            </Text>
            <Button className="primary" onClick={() => preview(modal)}>
              Retry
            </Button>
          </Modal>
        )}
      {modal === "preview" && !loadingArtwork && !previewFailed && (
        <Modal title="Preview" close={close}>
          <canvas
            ref={paintPreview}
            className="large"
            role="img"
            aria-label="Full poster preview"
          />
          <Button className="primary" onClick={() => preview("export")}>
            <Download /> Export
          </Button>
        </Modal>
      )}
      {modal === "export" && !loadingArtwork && !previewFailed && (
        <Modal
          title="Export poster"
          close={() => {
            if (!rendering) close();
          }}
        >
          {mobile ? (
            <>
              <div className="exportSummary">
                {exportPreview}
                <div>
                  <strong>{p.grid ? p.heading : m.title}</strong>
                  <Text className="hint exportSize" aria-live="polite">
                    {out.width} × {out.height} px · {size[2]} {note}
                  </Text>
                  <button
                    type="button"
                    disabled={rendering}
                    onClick={() => open("preview")}
                  >
                    <Eye /> Full preview
                  </button>
                </div>
              </div>
              <strong className="exportLabel">File format</strong>
            </>
          ) : (
            <>
              {exportPreview}
              <Text className="hint exportSize">
                {out.width} × {out.height} px · {size[2]} {note}
              </Text>
            </>
          )}
          <Box className="segment" role="group" aria-label="File format">
            {["png", "jpeg", "webm"].map((k) => (
              <Button
                key={k}
                disabled={
                  rendering ||
                  (k === "webm" &&
                    (typeof MediaRecorder === "undefined" ||
                      !MediaRecorder.isTypeSupported("video/webm") ||
                      !HTMLCanvasElement.prototype.captureStream))
                }
                aria-pressed={format === k}
                aria-label={
                  k === "webm" && mobile ? "Motion (WebM)" : undefined
                }
                onClick={() => fileType(k)}
              >
                {k === "webm" ? (
                  <span>
                    Motion
                    {mobile && <span className="motionFormat"> (WebM)</span>}
                  </span>
                ) : k === "png" ? (
                  "PNG"
                ) : (
                  "JPG"
                )}
              </Button>
            ))}
          </Box>
          {mobile && !video && (
            <strong className="exportLabel">Resolution</strong>
          )}
          {video ? (
            <>
              <Select
                label="Motion effect"
                disabled={rendering}
                data={["Light sweep", "Floating dust"].map((value) => ({
                  value,
                  label: value,
                }))}
                value={effect}
                onChange={(v) => v && setEffect(v)}
              />
              <Text className="hint">
                4 seconds · silent WebM · original size
              </Text>
            </>
          ) : (
            <Box className="segment" role="group" aria-label="Resolution">
              {["0", "2048", "4096"].map((v, i) => (
                <Button
                  disabled={rendering}
                  key={v}
                  aria-pressed={edge === v}
                  onClick={() => setEdge(v)}
                >
                  {["Original", "2K", "4K"][i]}
                </Button>
              ))}
            </Box>
          )}
          <ExportActions
            key={format + edge + effect}
            stage={stage}
            project={p}
            title={p.grid ? p.heading : m.title}
            ratio={size[2]}
            format={format}
            edge={edge}
            effect={effect}
            mobile={mobile}
            busy={rendering}
            setBusy={render}
            close={close}
            say={say}
          />
        </Modal>
      )}
      {modal === "more" && (
        <Modal title="Project options" close={close}>
          {mobile && (
            <>
              <Text className="hint">{saved}</Text>
              <Button
                className="action narrowPreview"
                onClick={() => preview("preview")}
              >
                <Eye /> Preview
              </Button>
              <Button className="action" onClick={() => open("projects")}>
                <FolderOpen /> Save a copy
              </Button>
            </>
          )}
          <Button className="action" onClick={() => open("presets")}>
            Style presets
          </Button>
          <Button
            className="action"
            onClick={() => {
              pick([{ ...blank, title: "Untitled" }]);
              collapse(false);
              go("Text");
            }}
          >
            Start a custom film
          </Button>
          <Button className="action resetAction" onClick={() => open("reset")}>
            Reset project
          </Button>
          <Text className="hint">
            {guest
              ? "Drafts are saved only in this browser. Clearing site data removes them."
              : "Drafts are saved on this device and synced to your account, including uploaded images and reviews."}{" "}
            Letterboxd imports and film searches use online services.
          </Text>
          <Text className="hint">
            Artwork from TMDB and Cinemeta. This product uses the TMDB API when
            configured but is not endorsed or certified by TMDB.
          </Text>
        </Modal>
      )}
      {modal === "reset" && (
        <Modal title="Reset this draft?" close={close}>
          <Text>
            Replace the current project with the sample. Your saved presets will
            stay.
          </Text>
          <Button className="dangerAction" onClick={clear}>
            Reset project
          </Button>
        </Modal>
      )}
      {modal === "presets" && (
        <Modal title="Style presets" close={close}>
          <TextInput
            aria-label="Preset name"
            placeholder="Preset name"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            className="primary"
            disabled={!name.trim()}
            onClick={() => {
              styles({ ...presets, [name.trim()]: stylePreset(s) });
              setName("");
              say("Style saved");
            }}
          >
            Save current style
          </Button>
          {Object.entries(presets).map(([k, v]) => (
            <Box className="row" key={k}>
              <Button
                className="action"
                onClick={() => {
                  patch(v);
                  close();
                }}
              >
                {k}
              </Button>
              <Button
                className="subtle"
                onClick={() => {
                  const copy = { ...presets };
                  delete copy[k];
                  styles(copy);
                }}
              >
                Delete
              </Button>
            </Box>
          ))}
        </Modal>
      )}
      {toast && (
        <Box className="toast" role="status">
          {toast}
        </Box>
      )}
    </Box>
  );
}
