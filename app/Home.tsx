"use client";
import {
  Suspense,
  use,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import type { InitialProjects } from "./api/library/projects";
import { SectionLink, navigate, warmEditor, clientScreen } from "./navigation";
import { set, del, get } from "idb-keyval";
import {
  syncItem,
  localEntries,
  syncWarning,
  type CloudRecord,
  type LocalItem,
} from "./cloud";
import { requestLibrary } from "./libraryClient";
import { Bar, launch, useConfirmation, useTask } from "./kit";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";
import {
  ArrowUpRight,
  Search,
  Trash2,
  ArrowRight,
  FolderOpen,
} from "lucide-react";
import {
  compose,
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
function mergeCloud(local: Item[], cloud: CloudRecord[]): Tile[] {
  const tiles = new Map<string, Tile>(
    cloud.map((row) => [row.id, { ...row, revision: row.modified }]),
  );
  for (const item of local) {
    if (
      !item.revision ||
      item.pending ||
      tiles.get(item.id)?.revision === item.revision
    )
      tiles.set(item.id, item);
  }
  return [...tiles.values()].sort((a, b) => b.modified - a.modified);
}
function ProjectShelves({
  projects,
  items,
  saved,
  shelf,
}: {
  projects?: InitialProjects;
  items: Tile[];
  saved: Tile[];
  shelf: (rows: Tile[], copies?: boolean) => ReactNode;
}) {
  const cloud = projects && use(projects);
  return (
    <>
      {shelf(cloud?.drafts ?? items)}
      {shelf(cloud?.projects ?? saved, true)}
    </>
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
    <section className="shelf">
      <div className="row">
        <h2>{all ? "All templates" : "Recommended templates"}</h2>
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
export default function Home({
  initialProjects,
  member: m,
  path,
  openDraft,
  flow,
}: {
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
  const { confirm, prompt } = useConfirmation();
  const dash = path === "dashboard",
    library = path === "library";
  // Start the linked feed during HTML parsing. The normal same-origin
  // fetch consumes this response without persisting personal reviews.
  if (dash && m.handle && typeof window === "undefined")
    preload("/api/" + diaryPath(m.handle), {
      as: "fetch",
      crossOrigin: "anonymous",
    });
  const lastRefresh = useRef(0);
  const opening = useRef(initialProjects);
  const [partial, setPartial] = useState(false);
  const checked = useRef(new Map<string, number>());
  async function refresh() {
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
    // Retain the preview when expanding it to the full library.
    if (!partial) {
      store(localDrafts);
      list(localCopies);
    }
    if (localDrafts.length || localCopies.length) setLoading(false);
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
          fail(syncWarning(e));
        }
      }
    }
    try {
      // Pending writes can change revisions after the page was rendered.
      const snapshot = retried ? null : await initial;
      const cloud =
        snapshot ?? (await requestLibrary({ action: "list", owner: m.owner }));
      setPartial(!!snapshot?.partial);
      if (retried) data = await localEntries<Item>(m.owner, true);
      checked.current = new Map(
        cloud.drafts.map((row: CloudRecord) => [row.id, row.modified]),
      );
      store(mergeCloud(retried ? filtered(drafts) : localDrafts, cloud.drafts));
      list(
        mergeCloud(retried ? filtered(copies) : localCopies, cloud.projects),
      );
    } catch {
      lastRefresh.current = 0;
      fail("Cloud library unavailable. Showing projects on this device.");
    } finally {
      setLoading(false);
    }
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
    open(null);
    toggle(false);
  }, [path]);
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
            <small>{["Single film", "Recap grid", "Diary recap"][i]}</small>
          </span>
          <ArrowUpRight />
        </Button>
      ))}
    </section>
  );
  function shelf(records: Tile[], copies = false) {
    if (!records.length) return null;
    return (
      <section className="shelf">
        <div className="row">
          <h2>{copies ? "Saved projects" : "Continue editing"}</h2>
          {dash && (
            <SectionLink href="/library">
              View library <ArrowRight />
            </SectionLink>
          )}
        </div>
        <div className="tiles">
          {records.slice(0, library ? undefined : 6).map((item) => {
            const { project: p, id } = item;
            const name =
              item.name ||
              (p?.grid ? p.heading : p?.films[0].title) ||
              "Untitled";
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
                </Button>
                {library && !copies && (
                  <Button
                    size="icon"
                    variant="secondary"
                    aria-label={"Delete draft " + name}
                    onClick={() =>
                      run(async () => {
                        if (
                          await confirm(
                            "Delete this draft?",
                            name +
                              (item.revision
                                ? " will be removed from your account and this device."
                                : " will be removed from this device."),
                          )
                        ) {
                          if (item.revision)
                            await requestLibrary({
                              action: "remove",
                              owner: m.owner,
                              draft: true,
                              id,
                              modified: item.revision,
                            });
                          await del(draftKey(m.owner) + ":" + id);
                          await refresh();
                        }
                      })
                    }
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  }
  return (
    <div className="frame privatePage">
      <Bar m={m} path={path} />
      <main className="home" data-studio-home={dash || path === "create"}>
        <div className="homeTitle">
          <div>
            {dash && <p>Welcome, {m.display}</p>}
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
            <Button variant="outline" onClick={() => toggle(true)}>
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
              <span className="findLabel">Find a film</span>
              <span className="createLabel">Create a poster</span>
            </Button>
          )}
        </div>
        {error}
        {busy && <p role="status">Preparing your project…</p>}
        {(dash || path === "create") && (
          <>
            {create}
            <div className="quick">
              <Button variant="ghost" onClick={() => open("import")}>
                {m.handle ? "Browse diary" : "Import from Letterboxd"}{" "}
                <ArrowUpRight />
              </Button>
              <Button
                variant="ghost"
                onPointerEnter={warmEditor}
                onFocus={warmEditor}
                onClick={() => run(() => launch(m, compose(m, demo)))}
              >
                Edit sample poster <ArrowUpRight />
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
            <p>Drafts and saved copies sync to your account as you work.</p>
            <Button asChild>
              <SectionLink href="/create">Create a design</SectionLink>
            </Button>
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
        <Monthly
          handle={m.handle}
          defaultCredit={m.credit}
          close={() => navigate("/dashboard")}
        />
      )}
    </div>
  );
}
