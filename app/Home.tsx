"use client";
import {
  Suspense,
  use,
  useMemo,
  useState,
  useEffect,
  useRef,
  type RefObject,
  type ReactNode,
} from "react";
import type { InitialProjects } from "./api/library/projects";
import { SectionLink, navigate, warmEditor, clientScreen } from "./navigation";
import { set, del, get } from "idb-keyval";
import {
  syncItem,
  guestProjects,
  localEntries,
  syncWarning,
  type CloudRecord,
  type LocalItem,
} from "./cloud";
import { requestLibrary } from "./libraryClient";
import { AccountAction } from "./AccountAction";
import { Bar, launch, useConfirmation, useTask } from "./kit";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Skeleton } from "./ui/skeleton";
import {
  ArrowUpRight,
  ArrowLeft,
  BookOpen,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Search,
  Trash2,
  ArrowRight,
  FolderOpen,
} from "lucide-react";
import {
  compose,
  guestOwner,
  looks,
  draftKey,
  projectPrefix,
  type Member,
} from "./profile";
import {
  thumbnail,
  blank,
  demo,
  templates,
  type Film,
  type Project,
  type Style,
} from "./model";
import { diaryPath, type createDiary } from "./diary";
import { preload } from "react-dom";
import dynamic from "next/dynamic";

const Source = dynamic(() => import("./Source").then((m) => m.Source));
const Monthly = clientScreen(() => import("./Monthly"), "monthly story");
const Library = clientScreen(
  async () => ({ default: (await import("./Library")).Library }),
  "projects",
);
type Item = LocalItem & { id: string };
type Tile = Omit<Item, "project"> & { project?: Project };
type LibraryListing = { drafts: CloudRecord[]; projects: CloudRecord[] };
export type LibraryCache = LibraryListing & {
  draftRevisions: Map<string, number>;
  copyRevisions: Map<string, number>;
};
function revisions(items: Item[]) {
  const seen = new Map<string, number>();
  for (const item of items) if (item.revision) seen.set(item.id, item.revision);
  return seen;
}
const libraryPageSize = 24;
function projectName({ name, project }: Tile) {
  return (
    name ||
    (project?.grid ? project.heading : project?.films[0].title) ||
    "Untitled"
  );
}
function mergeCloud(
  local: Item[],
  cloud: CloudRecord[],
  previouslySeen?: Map<string, number>,
): Tile[] {
  const tiles = new Map<string, Tile>(
    cloud.map((row) => [row.id, { ...row, revision: row.modified }]),
  );
  for (const item of local) {
    if (
      !item.revision ||
      item.pending ||
      // Offline, the last list can only rule out revisions it already saw.
      (previouslySeen && previouslySeen.get(item.id) !== item.revision) ||
      tiles.get(item.id)?.revision === item.revision
    )
      tiles.set(item.id, item);
  }
  return [...tiles.values()].sort((a, b) => b.modified - a.modified);
}
function ProjectShelves({
  projects,
  library,
  items,
  saved,
  shelf,
}: {
  projects?: InitialProjects;
  library: boolean;
  items: Tile[];
  saved: Tile[];
  shelf: (rows: Tile[], copies: boolean, query: string) => ReactNode;
}) {
  const cloud = projects && use(projects);
  const [search, setSearch] = useState("");
  const query = library ? search.trim().toLowerCase() : "";
  return (
    <>
      {library &&
        (search || Math.max(items.length, saved.length) > libraryPageSize) && (
          <Input
            type="search"
            aria-label="Search library by name"
            placeholder="Search library by name"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        )}
      {shelf(cloud?.drafts ?? items, false, query)}
      {shelf(cloud?.projects ?? saved, true, query)}
    </>
  );
}
type Preview = Pick<CloudRecord, "id" | "modified"> & { thumb: string };
function previewKey(row: Pick<CloudRecord, "id" | "modified">) {
  return row.id + ":" + row.modified;
}

function usePreviews(owner: string, draft: boolean, visible: Tile[]) {
  const [previews, setPreviews] = useState(() => new Map<string, string>());
  useEffect(() => {
    if (owner === guestOwner) return;
    const remote = visible.filter((item) => !item.project && !item.thumb);
    const ids = remote
      .filter((item) => !previews.has(previewKey(item)))
      .map((item) => item.id);
    if (!ids.length) return;
    let current = true;
    requestLibrary({ action: "previews", owner, draft, ids })
      .then((rows: Preview[]) => {
        if (!current) return;
        // Retain just this page. A newer revision must not get an old image.
        const next = new Map<string, string>();
        for (const item of remote) {
          const key = previewKey(item);
          next.set(key, previews.get(key) ?? "");
        }
        for (const row of rows) {
          const key = previewKey(row);
          if (next.has(key)) next.set(key, row.thumb);
        }
        setPreviews(next);
      })
      .catch(() => {}); // A failed preview must not block opening the project.
    return () => {
      current = false;
    };
  }, [visible, owner, draft, previews]);
  return previews;
}

function ProjectShelf({
  owner,
  records,
  query,
  busy,
  library,
  copies,
  action,
  renderTile,
}: {
  owner: string;
  records: Tile[];
  query: string;
  busy: boolean;
  library: boolean;
  copies: boolean;
  action: ReactNode;
  renderTile: (item: Tile, index: number) => ReactNode;
}) {
  const [requested, showPage] = useState({ query, page: 1 });
  const matches = useMemo(
    () =>
      query
        ? records.filter((item) =>
            projectName(item).toLowerCase().includes(query),
          )
        : records,
    [query, records],
  );
  const size = library ? libraryPageSize : 6;
  const pages = Math.max(1, Math.ceil(matches.length / size));
  const page =
    library && requested.query === query ? Math.min(requested.page, pages) : 1;
  // Clamp the page once a deletion or a search has settled.
  useEffect(() => {
    if (requested.page !== page && (!busy || requested.query !== query))
      showPage({ query, page });
  }, [busy, page, query, requested]);
  const start = (page - 1) * size;
  const visible = useMemo(
    () => matches.slice(start, start + size),
    [matches, start, size],
  );
  const previews = usePreviews(owner, !copies, visible);
  if (!records.length) return null;
  const label = copies ? "saved copies" : "drafts";
  function pageButton(name: string, target: number, icon: ReactNode) {
    const disabled = target === page || target < 1 || target > pages;
    const description = name + " page of " + label;
    return (
      <Button
        variant="ghost"
        size="icon"
        aria-label={description}
        title={description}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onClick={() => {
          if (!disabled) showPage({ query, page: target });
        }}
      >
        {icon}
      </Button>
    );
  }
  return (
    <section className="shelf projectShelf" data-copies={copies}>
      <div className="row">
        <h2>{copies ? "Saved copies" : "Continue editing"}</h2>
        {action}
        {library && pages > 1 && (
          <nav
            className="shelfPages"
            aria-label={copies ? "Saved copies" : "Drafts"}
          >
            {pageButton("First", 1, <ChevronFirst />)}
            {pageButton("Previous", page - 1, <ChevronLeft />)}
            <span aria-live="polite" aria-atomic="true">
              Page {page} of {pages}
            </span>
            {pageButton("Next", page + 1, <ChevronRight />)}
            {pageButton("Last", pages, <ChevronLast />)}
          </nav>
        )}
      </div>
      {library && (query || records.length > libraryPageSize) && (
        <div role="status" className="shelfResults">
          {query &&
            (matches.length
              ? `${matches.length} of ${records.length} ${label}`
              : `No matching ${label}`)}
        </div>
      )}
      <div className="tiles">
        {visible.map((item, index) => {
          const thumb = previews.get(previewKey(item));
          return renderTile(
            thumb && !item.project ? { ...item, thumb } : item,
            index,
          );
        })}
      </div>
    </section>
  );
}
function Templates({
  member: m,
  all,
  select,
}: {
  member: Member;
  all: boolean;
  select: (v: Style["template"]) => void;
}) {
  const list = [
    looks[m.look],
    ...templates.filter((t) => t !== looks[m.look]),
  ].slice(0, all ? templates.length : 6);
  return (
    <section className="shelf templateShelf">
      <div className="row">
        <h2>{all ? "All templates" : "Try a template"}</h2>
        {!all && (
          <SectionLink href="/templates">
            View all <ArrowRight />
          </SectionLink>
        )}
      </div>
      <div className="tiles">
        {list.map((t) => (
          <Button
            key={t}
            className="tile"
            size="bare"
            variant="ghost"
            onClick={() => select(t)}
          >
            <img
              className={t === "Premiere" ? "premiereSample" : undefined}
              src={"/templates/" + t.toLowerCase() + ".webp"}
              width={302}
              height={378}
              alt=""
            />
            {t}
          </Button>
        ))}
      </div>
    </section>
  );
}

// The center print is the starting point for both real and sample films.
function PosterDeck({
  member,
  choose,
  sample,
}: {
  member: Member;
  choose: (template: Style["template"]) => void;
  sample: (template: Style["template"]) => void;
}) {
  const initial = looks[member.look];
  const list = [initial, ...templates.filter((t) => t !== initial)];
  const [index, setIndex] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const current = list[index];
  const shift = (n: number) =>
    setIndex((i) => (i + n + list.length) % list.length);
  return (
    <section className="posterDeck" aria-label="Choose a poster style">
      <div className="deckHeading">
        <h1>New poster</h1>
        <span>
          Template {index + 1} of {list.length}
        </span>
      </div>
      <div
        className="deckStage"
        onTouchStart={(event) => {
          const point = event.touches[0];
          start.current =
            event.touches.length === 1
              ? { x: point.clientX, y: point.clientY }
              : null;
        }}
        onTouchCancel={() => {
          start.current = null;
        }}
        onTouchEnd={(event) => {
          if (!start.current) return;
          const point = event.changedTouches[0];
          const dx = point.clientX - start.current.x;
          if (
            Math.abs(dx) >
            Math.max(35, Math.abs(point.clientY - start.current.y))
          )
            shift(dx < 0 ? 1 : -1);
          start.current = null;
        }}
      >
        {[-1, 0, 1].map((offset) => {
          const name = list[(index + offset + list.length) % list.length];
          return (
            <button
              type="button"
              key={name}
              data-offset={offset}
              aria-label={offset ? "Show " + name : "Use " + name + " template"}
              onClick={() => (offset ? shift(offset) : choose(current))}
            >
              <img
                loading="lazy"
                className={name === "Premiere" ? "premiereSample" : undefined}
                alt=""
                src={"/templates/" + name.toLowerCase() + ".webp"}
              />
            </button>
          );
        })}
      </div>
      <div className="deckControls">
        <button
          type="button"
          aria-label="Previous style"
          onClick={() => shift(-1)}
        >
          <ArrowLeft />
        </button>
        <strong aria-live="polite">{current}</strong>
        <button type="button" aria-label="Next style" onClick={() => shift(1)}>
          <ArrowRight />
        </button>
      </div>
      <button
        type="button"
        className="chooseFilm"
        onClick={() => choose(current)}
      >
        <Search /> Choose a film
      </button>
      <button
        type="button"
        className="trySample"
        onClick={() => sample(current)}
        onPointerEnter={warmEditor}
        onFocus={warmEditor}
      >
        <Pencil /> Edit sample poster
      </button>
    </section>
  );
}
export default function Home({
  confirmed,
  initialProjects,
  member: m,
  path,
  openDraft,
  flow,
}: {
  confirmed: RefObject<LibraryCache | null>;
  initialProjects?: InitialProjects;
  flow: ReturnType<typeof createDiary>;
  openDraft: (id: string, revision?: number) => void;
  member: Member;
  path: string;
}) {
  const [recent, update] = useState<Film[] | null>(m.handle ? null : []);
  const [feedError, warn] = useState(false);
  const [items, store] = useState<Tile[]>([]),
    [saved, list] = useState<Tile[]>([]),
    [legacy, old] = useState<[string, Item][]>([]);
  const [mode, open] = useState<"grid" | "single" | "import" | null>(null);
  const [template, select] = useState<Style["template"]>(looks[m.look]);
  const { busy, run, error, fail } = useTask();
  const [loading, setLoading] = useState(true);
  const [manage, toggle] = useState(false);
  const [collection, filter] = useState("All");
  const [deleting, setDeleting] = useState(false);
  const { confirm, prompt } = useConfirmation();
  const dash = path === "dashboard",
    library = path === "library";
  const guest = m.owner === guestOwner;
  const [canImport, offerImport] = useState(false);
  useEffect(() => {
    if (guest || !(dash || library)) return;
    let current = true;
    guestProjects(m.owner)
      .then((found) => {
        if (current) offerImport(found);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [dash, library, m.owner, guest]);
  const content = useRef<HTMLElement>(null);
  const deletedIndex = useRef<number | null>(null);
  useEffect(() => {
    const index = deletedIndex.current;
    if (deleting || index === null) return;
    deletedIndex.current = null;
    // The dialog's original trigger is gone. Respect focus moved during sync.
    if (
      !library ||
      document.activeElement !== document.body ||
      !content.current
    )
      return;
    const tiles = content.current.querySelectorAll<HTMLButtonElement>(
      '[data-copies="false"] .tile',
    );
    (tiles[Math.min(index, tiles.length - 1)] ?? content.current).focus();
  }, [deleting, library]);
  // Start the linked feed during HTML parsing. The normal same-origin
  // fetch consumes this response without persisting personal reviews.
  if (dash && m.handle && typeof window === "undefined")
    preload("/api/" + diaryPath(m.handle), {
      as: "fetch",
      crossOrigin: "anonymous",
    });
  const lastRefresh = useRef(0);
  const refreshId = useRef(0);
  useEffect(
    () => () => {
      refreshId.current++;
      lastRefresh.current = 0;
    },
    [],
  );
  const opening = useRef(initialProjects);
  const [partial, setPartial] = useState(false);
  const checked = useRef(new Map<string, number>());
  async function refresh() {
    const request = ++refreshId.current;
    const initial = opening.current;
    opening.current = undefined;
    lastRefresh.current = Date.now();
    checked.current.clear();
    let data = await localEntries<Item>(m.owner, true);
    const drafts = draftKey(m.owner) + ":";
    const filtered = (prefix: string) =>
      data
        .filter(
          ([k, v]) =>
            typeof k === "string" && k.startsWith(prefix) && v?.project,
        )
        .map(([k, v]) => ({ ...v, id: k.slice(prefix.length) }))
        .sort((a, b) => b.modified - a.modified);
    const copies = projectPrefix(m.owner);
    const localDrafts = filtered(drafts),
      localCopies = filtered(copies);
    // Device storage can contain old revisions and lack cloud-only projects.
    // Publish one reconciled list, keeping the current shelves while we wait.
    if (request !== refreshId.current) return;
    if (guest) {
      store(localDrafts);
      list(localCopies);
      setLoading(false);
      return;
    }
    old(
      data.filter(
        ([k, v]) =>
          typeof k === "string" &&
          (k === "filmstrip-v1" || k.startsWith("filmstrip-project-")) &&
          v?.project,
      ),
    );
    // Retry pending writes left by a closed editor or a disconnected device.
    let retried = false;
    for (const records of [localDrafts, localCopies]) {
      for (const item of records) {
        if (!item.pending) continue;
        retried = true;
        try {
          await syncItem(m.owner, item.id, records === localDrafts);
        } catch (e) {
          if (request === refreshId.current) fail(syncWarning(e));
        }
      }
    }
    let cloud: LibraryListing | null;
    let fallback: LibraryCache | null = null;
    let complete = false;
    try {
      // Pending writes can change revisions after the page was rendered.
      const snapshot = retried ? null : await initial;
      const result: LibraryListing =
        snapshot ?? (await requestLibrary({ action: "list", owner: m.owner }));
      if (retried) data = await localEntries<Item>(m.owner, true);
      if (request !== refreshId.current) return;
      setPartial(!!snapshot?.partial);
      cloud = result;
      complete = !snapshot?.partial;
      checked.current = new Map(
        result.drafts.map((row) => [row.id, row.modified]),
      );
    } catch {
      if (request !== refreshId.current) return;
      lastRefresh.current = 0;
      fallback = confirmed.current;
      cloud = fallback;
      if (partial && !cloud) {
        fail("Cloud library unavailable. Showing recent projects.");
        return;
      }
      fail(
        cloud
          ? "Cloud library unavailable. Showing the last known list."
          : "Cloud library unavailable. Showing projects on this device.",
      );
    }
    const currentDrafts = retried ? filtered(drafts) : localDrafts;
    const currentCopies = retried ? filtered(copies) : localCopies;
    if (cloud && complete)
      confirmed.current = {
        drafts: cloud.drafts,
        projects: cloud.projects,
        draftRevisions: revisions(currentDrafts),
        copyRevisions: revisions(currentCopies),
      };
    store(
      cloud
        ? mergeCloud(currentDrafts, cloud.drafts, fallback?.draftRevisions)
        : currentDrafts,
    );
    list(
      cloud
        ? mergeCloud(currentCopies, cloud.projects, fallback?.copyRevisions)
        : currentCopies,
    );
    setLoading(false);
  }
  useEffect(() => {
    if (
      (dash || library) &&
      ((library && partial) || Date.now() - lastRefresh.current >= 30_000)
    )
      refresh().catch(() => fail("Device storage is unavailable."));
  }, [dash, library, partial]);
  useEffect(() => {
    if (dash && m.handle)
      flow
        .read()
        .then((entries) => {
          warn(false);
          update(entries);
        })
        .catch(() => {
          warn(true);
          update([]);
        });
  }, [dash, flow]);
  useEffect(() => {
    open(
      path === "create" && new URLSearchParams(location.search).has("poster")
        ? "single"
        : null,
    );
    toggle(false);
    filter("All");
  }, [path]);
  async function copyGuestDesigns() {
    if (
      !(await confirm(
        "Back up designs on this device?",
        "Copy drafts and saved copies from this browser to " +
          m.display +
          "’s account, including images and reviews? The originals stay in this browser. Only copy your own work.",
        "Copy designs",
      ))
    )
      return;
    await guestProjects(m.owner, true);
    offerImport(false);
    await refresh();
  }
  async function migrate() {
    if (
      !(await confirm(
        "Import earlier projects?",
        "Copy previous projects from this browser into " +
          m.display +
          "? Only import work that belongs to you.",
      ))
    )
      return;
    for (const [key, value] of legacy) {
      if (key === "filmstrip-v1") {
        const draft = draftKey(m.owner) + ":legacy";
        if (!(await get(draft)))
          await set(draft, { ...value, modified: Date.now() });
        if (value.styles)
          await set("styles:" + m.owner, {
            ...value.styles,
            ...(await get("styles:" + m.owner)),
          });
      } else if (!(await get(projectPrefix(m.owner) + value.id)))
        await set(projectPrefix(m.owner) + value.id, value);
    }
    await refresh();
  }
  function pick(films: Film[], heading?: string) {
    open(null);
    run(async () => {
      const p = compose(
        m,
        films[0],
        mode === "import" ? looks[m.look] : template,
      );
      if (mode === "grid" || films.length === 4) {
        p.grid = true;
        p.films = films.length === 4 ? films : [films[0], blank, blank, blank];
        if (heading) p.heading = heading;
      }
      await launch(m, p);
    });
  }
  const create = (
    <section className="formats" aria-label="Create a design">
      {(["Poster", "Four films", "Monthly story"] as const).map((kind, i) => (
        <Button
          key={kind}
          size="bare"
          variant="ghost"
          className={"formatCard format" + i}
          aria-label={kind}
          data-preferred={m.kind === kind}
          style={{ order: m.kind === kind ? -1 : i }}
          onClick={() => {
            select(looks[m.look]);
            if (i === 2) navigate("/monthly");
            else open(i ? "grid" : "single");
          }}
        >
          <span aria-hidden className="formatArt">
            {i === 0 ? (
              <>
                <img src="/previews/b0.webp" alt="" />
                <b>2049</b>
              </>
            ) : i === 1 ? (
              ["b5", "b2", "b3", "p4"].map((src) => (
                <img alt="" src={"/previews/" + src + ".webp"} key={src} />
              ))
            ) : (
              <>
                <b>
                  {new Date()
                    .toLocaleString("en", { month: "short", timeZone: "UTC" })
                    .toUpperCase()}
                </b>
                {["b0", "p4", "b2", "p3", "b3", "b5"].map((src) => (
                  <img alt="" src={"/previews/" + src + ".webp"} key={src} />
                ))}
              </>
            )}
          </span>
          <span>
            {kind}
            <small>
              {
                [
                  "Pick a film and add your review",
                  "Arrange four watches in a grid",
                  "Turn a month of diary entries into stories",
                ][i]
              }
            </small>
          </span>
          <ArrowUpRight />
        </Button>
      ))}
    </section>
  );
  function shelf(records: Tile[], copies: boolean, query: string) {
    return (
      <ProjectShelf
        owner={m.owner}
        query={query}
        busy={busy}
        records={records}
        copies={copies}
        library={library}
        action={
          dash ? (
            <SectionLink href="/library">
              View library <ArrowRight />
            </SectionLink>
          ) : (
            copies && (
              <Button
                className="manageCopies"
                variant="ghost"
                onClick={() => toggle(true)}
              >
                Manage copies
              </Button>
            )
          )
        }
        renderTile={(item, index) => {
          const { project: p, id } = item;
          const name = projectName(item);
          const src =
            item.thumb ||
            (p && thumbnail(p.films[0].still || p.films[0].poster));
          return (
            <div className="work" key={id}>
              <Button
                variant="ghost"
                className="tile"
                size="bare"
                onPointerEnter={warmEditor}
                onFocus={warmEditor}
                onClick={() =>
                  copies
                    ? run(async () => {
                        const project =
                          p ??
                          (
                            await requestLibrary({
                              action: "pull",
                              owner: m.owner,
                              id,
                            })
                          ).project;
                        await launch(m, project);
                      })
                    : openDraft(
                        id,
                        Date.now() - lastRefresh.current < 30_000
                          ? checked.current.get(id)
                          : undefined,
                      )
                }
              >
                {src ? (
                  <img alt="" src={src} />
                ) : (
                  <FolderOpen aria-label="Cloud project" />
                )}
                <span>{name}</span>
                <small className="projectDate" suppressHydrationWarning>
                  {copies ? "Saved" : "Draft"} ·{" "}
                  {new Date(item.modified).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </small>
                <span className="resume">
                  <Pencil /> Edit
                </span>
              </Button>
              {library && !copies && (
                <Button
                  size="icon"
                  variant="secondary"
                  aria-label={"Delete draft " + name}
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirm(
                        "Delete this draft?",
                        name +
                          (item.revision
                            ? " will be removed from your account and this device."
                            : " will be removed from this device."),
                        "Delete draft",
                        true,
                      )
                    ) {
                      setDeleting(true);
                      await run(async () => {
                        if (item.revision)
                          await requestLibrary({
                            action: "remove",
                            owner: m.owner,
                            draft: true,
                            id,
                            modified: item.revision,
                          });
                        await del(draftKey(m.owner) + ":" + id);
                        deletedIndex.current = index;
                        const previous = confirmed.current;
                        if (previous)
                          confirmed.current = {
                            ...previous,
                            drafts: previous.drafts.filter(
                              (draft) => draft.id !== id,
                            ),
                          };
                        store((current) =>
                          current.filter((draft) => draft.id !== id),
                        );
                        await refresh();
                      });
                      setDeleting(false);
                    }
                  }}
                >
                  <Trash2 />
                  <span className="deleteLabel">Delete</span>
                </Button>
              )}
            </div>
          );
        }}
      />
    );
  }
  return (
    <div className="frame privatePage">
      <Bar m={m} path={path} />
      <main
        ref={content}
        tabIndex={library ? -1 : undefined}
        className="home"
        data-screen={path}
        data-collection={collection}
      >
        <div className="homeTitle">
          <div>
            {dash && !guest && <p>Welcome, {m.display}</p>}
            <h1>
              {dash
                ? "Your studio"
                : library
                  ? "Your library"
                  : path === "templates"
                    ? "Templates"
                    : path === "monthly"
                      ? "Monthly story"
                      : "Create"}
            </h1>
          </div>
          {library ? (
            <Button
              className="manageProjects"
              variant="outline"
              onClick={() => toggle(true)}
            >
              <FolderOpen />
              Manage projects
            </Button>
          ) : (
            <Button
              className="cta"
              onClick={() => {
                select(looks[m.look]);
                open("single");
              }}
            >
              <Search />
              Find a film
            </Button>
          )}
        </div>
        {library && guest && (
          <div className="deviceNotice localLibrary">
            <span>
              <strong>Saved on this device</strong> Clearing site data removes
              these designs.
            </span>
            <AccountAction feature="backup" />
          </div>
        )}
        {(library || dash) && canImport && (
          <div className="deviceNotice">
            <span>You have designs saved on this device.</span>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => run(copyGuestDesigns)}
            >
              Copy to my account
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => offerImport(false)}
            >
              Later
            </Button>
          </div>
        )}
        {library && (
          <div
            className="collectionFilter segment"
            role="group"
            aria-label="Show projects"
          >
            {["All", "Drafts", "Saved"].map((label) => (
              <Button
                key={label}
                size="bare"
                variant="ghost"
                aria-pressed={collection === label}
                onClick={() => filter(label)}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
        {error}
        {dash && (
          <PosterDeck
            member={m}
            choose={(t) => {
              select(t);
              open("single");
            }}
            sample={(t) => run(() => launch(m, compose(m, demo, t)))}
          />
        )}
        {busy && (
          <p role="status">
            {deleting ? "Deleting draft…" : "Preparing your project…"}
          </p>
        )}
        {(dash || path === "create") && (
          <>
            {create}
            <div className="quick">
              <Button
                variant="ghost"
                aria-label={
                  m.handle ? "Browse diary" : "Import from Letterboxd"
                }
                onClick={() => open("import")}
              >
                <BookOpen className="diaryIcon" />
                <span>
                  {m.handle ? "Browse diary" : "Import from Letterboxd"}
                  <small>
                    {m.handle
                      ? "Use your recent watches"
                      : "Use a public diary, review or export file"}
                  </small>
                </span>
                <ArrowUpRight />
              </Button>
              <Button
                variant="ghost"
                aria-label="Edit sample poster"
                onPointerEnter={warmEditor}
                onFocus={warmEditor}
                onClick={() => run(() => launch(m, compose(m, demo)))}
              >
                <img
                  className="samplePrint"
                  alt=""
                  src="/templates/cinema.webp"
                />
                <span>
                  Edit sample poster
                  <small>
                    Try a new layout, change the artwork or add your rating.
                  </small>
                </span>
                <ChevronRight />
              </Button>
            </div>
          </>
        )}
        {dash && m.handle && (
          <section className="shelf recentWatches">
            <div className="row">
              <h2>Recent watches</h2>
              <SectionLink href="/monthly">
                Monthly story <ArrowRight />
              </SectionLink>
            </div>
            {recent === null ? (
              <Skeleton className="h-32" />
            ) : recent.length ? (
              <div className="tiles">
                {recent.slice(0, 6).map((f, i) => (
                  <Button
                    key={i}
                    variant="ghost"
                    size="bare"
                    className="tile"
                    disabled={busy}
                    onPointerEnter={warmEditor}
                    onFocus={warmEditor}
                    onClick={() =>
                      run(async () =>
                        launch(
                          m,
                          compose(
                            m,
                            f.poster && /^\d+$/.test(f.id)
                              ? { ...blank, ...f, needsDetails: true }
                              : await flow.details(f),
                          ),
                        ),
                      )
                    }
                  >
                    {f.poster ? (
                      <img alt="" src={thumbnail(f.poster)} />
                    ) : (
                      <Skeleton />
                    )}
                    <span>
                      {i === 0 ? "Latest · " : ""}
                      {f.title}
                    </span>
                  </Button>
                ))}
              </div>
            ) : (
              <p>
                {feedError
                  ? "Couldn’t refresh your diary. Try again later."
                  : "No recent public entries. Start with a film search."}
              </p>
            )}
          </section>
        )}
        {(dash || library) && (
          <Suspense fallback={null}>
            <ProjectShelves
              key={path}
              library={library}
              projects={dash && loading ? initialProjects : undefined}
              items={items}
              saved={saved}
              shelf={shelf}
            />
          </Suspense>
        )}
        {library && loading && !error && (
          <div className="empty" role="status">
            Loading your library…
          </div>
        )}
        {library && !loading && !items.length && !saved.length && (
          <div className="empty">
            <h2>Your next design starts here.</h2>
            <p>
              {guest
                ? "Drafts and saved copies will appear here in this browser."
                : "Drafts and saved copies sync to your account as you work."}
            </p>
            <Button asChild>
              <SectionLink href="/create">Create a design</SectionLink>
            </Button>
          </div>
        )}
        {library &&
          !loading &&
          (items.length > 0 || saved.length > 0) &&
          ((collection === "Drafts" && !items.length) ||
            (collection === "Saved" && !saved.length)) && (
            <div className="empty collectionEmpty">
              <h2>
                {collection === "Drafts"
                  ? "No drafts yet"
                  : "No saved copies yet"}
              </h2>
              <p>
                {collection === "Drafts"
                  ? "Start a design and your draft will appear here."
                  : "Open a draft and choose Save a copy from Project options."}
              </p>
              {collection === "Saved" ? (
                <Button onClick={() => openDraft(items[0].id)}>
                  Open latest draft
                </Button>
              ) : (
                <Button asChild>
                  <SectionLink href="/create">Create a design</SectionLink>
                </Button>
              )}
            </div>
          )}
        {library && legacy.length > 0 && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => run(migrate)}
          >
            Import earlier device projects
          </Button>
        )}
        {(dash || path === "templates" || path === "create") && (
          <Templates
            member={m}
            all={path === "templates"}
            select={(t) => {
              select(t);
              open("single");
            }}
          />
        )}
      </main>
      {prompt}
      {manage && (
        <Library
          owner={m.owner}
          resumeDraft={items.length ? () => openDraft(items[0].id) : undefined}
          close={() => {
            toggle(false);
            run(refresh);
          }}
          load={(p) => run(() => launch(m, p))}
        />
      )}
      {mode && (
        <Source
          flow={flow}
          handle={m.handle}
          diary={mode === "import"}
          close={() => open(null)}
          pick={pick}
        />
      )}
      {path === "monthly" && (
        <Monthly handle={m.handle} close={() => navigate("/dashboard")} />
      )}
    </div>
  );
}
