"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import type Konva from "konva";
import { entries, set, del, get } from "idb-keyval";
import { Library } from "./Library";
import {
  syncItem,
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
  art,
  blank,
  demo,
  templates,
  type Film,
  type Project,
  type Style,
} from "./model";
import { createDiary } from "./diary";
import { Source } from "./Source";

const Monthly = dynamic(() => import("./Monthly"), { ssr: false });
const Poster = dynamic(() => import("./Poster"), { ssr: false });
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
  ].slice(0, all ? 12 : 6);
  const [pics, show] = useState<string[]>([]);
  const stage = useRef<Konva.Stage>(null);
  const i = pics.length;
  const movie = {
    ...demo,
    still: demo.stills[[0, 2, 5, 3, 8, 6][i % 6]],
    poster: demo.posters[i % 6],
  };
  return (
    <section className="shelf">
      <div className="row">
        <h2>{all ? "All templates" : "Recommended templates"}</h2>
        {!all && (
          <a href="/templates">
            View all <ArrowRight />
          </a>
        )}
      </div>
      <div className="tiles">
        {list.map((t, j) => (
          <Button
            key={t}
            className="tile"
            size="bare"
            variant="ghost"
            onClick={() => select(t)}
          >
            {pics[j] ? <img src={pics[j]} alt="" /> : <Skeleton />}
            {t}
          </Button>
        ))}
      </div>
      {i < list.length && (
        <div className="offline-render" aria-hidden>
          <Poster
            key={i}
            project={compose({ ...m, format: "Portrait" }, movie, list[i])}
            stageRef={stage}
            change={() => {}}
            onState={(note) => {
              if (!note.startsWith("Loading") && stage.current) {
                const url = stage.current
                  .getLayers()[0]
                  .toDataURL({ pixelRatio: 0.28, mimeType: "image/jpeg" });
                show((p) => (p.length === i ? [...p, url] : p));
              }
            }}
          />
        </div>
      )}
    </section>
  );
}
export default function Home({
  member: m,
  path,
}: {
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
  const flow = useMemo(() => createDiary(m.handle), [m.handle, m.owner]);
  const [loading, setLoading] = useState(true);
  const [manage, toggle] = useState(false);
  const { confirm, prompt } = useConfirmation();
  const dash = path === "dashboard",
    library = path === "library";
  async function refresh() {
    let data = await entries<string, Item>();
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
    store(filtered(drafts));
    list(filtered(copies));
    setLoading(false);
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
    for (const prefix of [drafts, copies]) {
      for (const item of filtered(prefix)) {
        if (!item.pending) continue;
        retried = true;
        try {
          await syncItem(m.owner, item.id, prefix === drafts);
        } catch (e) {
          fail(syncWarning(e));
        }
      }
    }
    try {
      const cloud = await requestLibrary({ action: "list", owner: m.owner });
      if (retried) data = await entries<string, Item>();
      store(mergeCloud(filtered(drafts), cloud.drafts));
      list(mergeCloud(filtered(copies), cloud.projects));
    } catch {
      fail("Cloud library unavailable. Showing projects on this device.");
    }
  }
  useEffect(() => {
    if (dash || library)
      refresh().catch(() => fail("Device storage is unavailable."));
    if (dash && m.handle)
      flow
        .read()
        .then(update)
        .catch(() => {
          warn(true);
          update([]);
        });
  }, []);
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
            if (i === 2) location.assign("/monthly");
            else open(i ? "grid" : "single");
          }}
        >
          <span aria-hidden className="formatArt">
            {i === 0 ? (
              <>
                <img src="/film/b0.jpg" alt="" />
                <b>2049</b>
              </>
            ) : i === 1 ? (
              ["b5", "b2", "b3", "p4"].map((src) => (
                <img alt="" src={"/film/" + src + ".jpg"} key={src} />
              ))
            ) : (
              <>
                <b>
                  {new Date()
                    .toLocaleString("en", { month: "short", timeZone: "UTC" })
                    .toUpperCase()}
                </b>
                {["b0", "p4", "b2", "p3", "b3", "b5"].map((src) => (
                  <img alt="" src={"/film/" + src + ".jpg"} key={src} />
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
            <a href="/library">
              View library <ArrowRight />
            </a>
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
              item.thumb || (p && art(p.films[0].still || p.films[0].poster));
            return (
              <div className="work" key={id}>
                <Button
                  variant="ghost"
                  className="tile"
                  size="bare"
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
                      : location.assign("/editor/" + id)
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
              <a href="/monthly">
                Monthly story <ArrowRight />
              </a>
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
                    onClick={() =>
                      run(async () =>
                        launch(m, compose(m, await flow.details(f))),
                      )
                    }
                  >
                    {f.poster ? (
                      <img alt="" src={art(f.poster)} />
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
          <>
            {shelf(items)}
            {shelf(saved, true)}
          </>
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
              <a href="/create">Create a design</a>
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
          close={() => location.assign("/dashboard")}
        />
      )}
    </div>
  );
}
