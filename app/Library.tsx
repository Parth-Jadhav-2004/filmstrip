"use client";

import {
  Box,
  ToolButton as Button,
  Text,
  TextInput,
  Image,
  Checkbox,
  Title,
  Anchor,
} from "./ui/editor";
import { useState, useRef, useEffect } from "react";
import { set, del } from "idb-keyval";
import dynamic from "next/dynamic";
import { Download, CloudUpload } from "lucide-react";
import type Konva from "konva";
import { Modal } from "./controls";
import { still } from "./export";
import { start as sampleProject, type Project } from "./model";
const Poster = dynamic(() => import("./Poster"), { ssr: false });
type RecordInfo = { name: string; id: string; modified: number };
type Saved = RecordInfo & { project: Project; thumb: string };
type Account = {
  name?: string;
  hosted: boolean;
  projects: RecordInfo[];
  letterboxd: string;
};
import { guestOwner, projectPrefix } from "./profile";
import { requestLibrary } from "./libraryClient";
import { localEntries, saveLocal, syncItem, syncWarning } from "./cloud";
function Batch({
  items,
  finish,
}: {
  items: Saved[];
  finish: (message: string) => void;
}) {
  const [i, next] = useState(0),
    stage = useRef<Konva.Stage>(null),
    link = useRef<HTMLAnchorElement>(null);
  const files = useRef<Record<string, Uint8Array>>({}),
    working = useRef(-1);
  const item = items[i];
  async function render(note: string) {
    if (note.startsWith("Loading") || working.current === i || !stage.current)
      return;
    working.current = i;
    try {
      if (note.includes("unavailable")) throw Error();
      const blob = await still(stage.current.getLayers()[0], "png", "0");
      if (!blob) throw Error();
      files.current[
        i + 1 + "-" + item.name.replace(/[^\p{L}\p{N}]+/gu, "-") + ".png"
      ] = new Uint8Array(await blob.arrayBuffer());
      if (i + 1 < items.length) return next(i + 1);
      const { zipSync } = await import("fflate");
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(zipSync(files.current, { level: 0 }))], {
          type: "application/zip",
        }),
      );
      if (link.current) {
        link.current.href = url;
        link.current.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      finish("ZIP exported");
    } catch {
      finish("Batch failed. Check artwork in " + item.name);
    }
  }
  return (
    <>
      <Text role="status">
        Rendering {i + 1} / {items.length}
      </Text>
      <Anchor hidden ref={link} download="filmstrip.zip" />
      <Box className="offline-render" aria-hidden>
        <Poster
          key={item.id}
          stageRef={stage}
          project={item.project}
          change={() => {}}
          onState={render}
        />
      </Box>
    </>
  );
}
export function Library({
  owner,
  saveOnly = false,
  resumeDraft,
  p = sampleProject,
  stage,
  close,
  load,
  ready,
}: {
  owner: string;
  saveOnly?: boolean;
  resumeDraft?: () => void;
  p?: Project;
  stage?: React.RefObject<Konva.Stage | null>;
  close: () => void;
  load: (p: Project) => void;
  ready?: boolean;
}) {
  const prefix = projectPrefix(owner);
  const guest = owner === guestOwner;
  const [list, local] = useState<Saved[]>([]),
    [account, setAccount] = useState<Account>(),
    [tab, view] = useState("Device");

  const [name, title] = useState(
    (p.grid ? p.heading : p.films[0].title).slice(0, 80),
  );
  const [message, say] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, select] = useState<string[]>([]),
    [batch, start] = useState<Saved[]>([]);
  const [pending, confirm] = useState("");
  const [manage, setManage] = useState(false);
  const showCopies = !stage || !saveOnly || manage;
  const visibleOwner = useRef<string | null>(null);
  const [created, setCreated] = useState(false);
  const [editing, edit] = useState(""),
    [newName, rename] = useState("");
  async function reload() {
    const data = await localEntries<Saved>(owner);
    local(data.map(([, v]) => v).sort((a, b) => b.modified - a.modified));
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    say("");
    confirm("");
    try {
      await fn();
    } catch (e) {
      say(e instanceof Error ? e.message : "Storage unavailable.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    // The mobile save dialog doesn't display copies or need their artwork.
    if (!showCopies) return;
    visibleOwner.current = owner;
    reload().catch(() => say("Local storage unavailable"));
    return () => {
      visibleOwner.current = null;
    };
  }, [showCopies, owner]);
  async function refresh() {
    const info: Account = await requestLibrary({
      action: "list",
      owner,
      copiesOnly: true,
    });

    setAccount(info);
  }
  async function saveCopy(item: Saved) {
    await saveLocal(owner, item.id, false, item);
    // The viewport may have changed while IndexedDB was writing.
    if (visibleOwner.current === owner) await reload();
    say("Saved locally");
    if (guest) return;
    try {
      await syncItem(owner, item.id, false);
      say("Saved to cloud");
    } catch (error) {
      say(syncWarning(error));
    }
  }
  function save(id = crypto.randomUUID() as string, label = name) {
    return run(async () => {
      if (!stage?.current || !ready)
        throw Error("Wait for artwork and fill all slots first.");
      const thumb = stage.current
        .getLayers()[0]
        .toDataURL({ pixelRatio: 0.12, mimeType: "image/jpeg" });
      await saveCopy({
        id,
        name: label.trim(),
        thumb,
        project: p,
        modified: Date.now(),
      });
      setCreated(true);
    });
  }
  function verify(key: string, label: string, fn: () => void) {
    return (
      <Button
        disabled={busy}
        className="subtle"
        onClick={() => (pending === key ? fn() : confirm(key))}
      >
        {pending === key ? "Confirm" : label}
      </Button>
    );
  }
  if (!showCopies) {
    return (
      <Modal title={created ? "Copy saved" : "Save a copy"} close={close}>
        {created ? (
          <>
            <Text role="status">{message}</Text>
            <Button className="primary" onClick={close}>
              Back to editor
            </Button>
          </>
        ) : (
          <>
            <TextInput
              label="Copy name"
              maxLength={80}
              value={name}
              onChange={(e) => title(e.target.value)}
              disabled={busy}
            />
            <Text className="hint">
              {ready
                ? guest
                  ? "Your draft stays editable. This copy stays in this browser."
                  : "Your draft stays editable. This copy saves on this device and syncs to your account."
                : "Wait for artwork to load and fill every film slot to save a copy."}
            </Text>
            {message && <Text role="status">{message}</Text>}
            <Button
              className="primary"
              disabled={busy || !name.trim() || !ready}
              onClick={() => save()}
            >
              {busy ? "Saving…" : "Save copy"}
            </Button>
          </>
        )}
        <Button
          className="action"
          disabled={busy}
          onClick={() => setManage(true)}
        >
          Manage saved copies
        </Button>
      </Modal>
    );
  }
  return (
    <Modal
      title={stage && !saveOnly ? "Projects" : "Manage saved copies"}
      close={close}
    >
      {!guest && (
        <Box className="segment">
          {["Device", "Account"].map((k) => (
            <Button
              key={k}
              disabled={busy || !!batch.length}
              aria-pressed={tab === k}
              onClick={() => {
                view(k);
                say("");
                confirm("");
                if (k === "Account") run(refresh);
              }}
            >
              {k}
            </Button>
          ))}
        </Box>
      )}
      {message && (
        <Text role="status" className="hint">
          {message}
        </Text>
      )}
      {tab === "Device" ? (
        <>
          {stage && (
            <Box className="searchForm">
              <TextInput
                maxLength={80}
                aria-label="Project name"
                placeholder="Project name"
                value={name}
                onChange={(e) => title(e.target.value)}
              />
              <Button
                className="primary"
                disabled={busy || !name.trim() || !ready}
                onClick={() => save()}
              >
                Save copy
              </Button>
            </Box>
          )}
          {!list.length && (
            <>
              <Text className="hint">
                {stage
                  ? "Save a named copy to keep it separately from your autosaved draft."
                  : guest
                    ? "No saved copies yet. Open a draft to save a copy."
                    : "No copies on this device. Open a draft to save a copy or check Account for synced copies."}
              </Text>
              {!stage && (
                <Button className="action" onClick={resumeDraft ?? close}>
                  {resumeDraft ? "Open latest draft" : "Back to library"}
                </Button>
              )}
            </>
          )}
          {batch.length ? (
            <Batch
              items={batch}
              finish={(v) => {
                start([]);
                say(v);
              }}
            />
          ) : (
            list.length > 0 && (
              <>
                <Button
                  className="action"
                  disabled={!selected.length}
                  onClick={() =>
                    start(list.filter((item) => selected.includes(item.id)))
                  }
                >
                  <Download />
                  Export selected PNGs as ZIP ({selected.length})
                </Button>
                {list.map((item) => (
                  <Box key={item.id} className="projectCard">
                    <Image src={item.thumb} alt="" />
                    <Box>
                      {editing === item.id ? (
                        <Box className="searchForm">
                          <TextInput
                            aria-label="Project name"
                            value={newName}
                            maxLength={80}
                            onChange={(e) => rename(e.target.value)}
                          />
                          <Button
                            className="subtle"
                            disabled={busy || !newName.trim()}
                            onClick={() =>
                              run(async () => {
                                await saveCopy({
                                  ...item,
                                  name: newName.trim(),
                                  modified: Date.now(),
                                });
                                edit("");
                              })
                            }
                          >
                            Save
                          </Button>
                        </Box>
                      ) : (
                        <Button
                          className="projectTitle"
                          onClick={() => load(item.project)}
                        >
                          {item.name}
                        </Button>
                      )}
                      <Box component="small">
                        {new Date(item.modified).toLocaleString()}
                      </Box>
                      <Box className="row">
                        <Button
                          className="subtle"
                          onClick={() => load(item.project)}
                        >
                          Open
                        </Button>
                        <Button
                          className="subtle"
                          onClick={() => {
                            edit(editing === item.id ? "" : item.id);
                            rename(item.name);
                          }}
                        >
                          {editing === item.id ? "Cancel" : "Rename"}
                        </Button>
                        {stage &&
                          verify("update" + item.id, "Overwrite", () =>
                            save(item.id, item.name),
                          )}
                        {verify("delete" + item.id, "Delete", () =>
                          run(async () => {
                            await del(prefix + item.id);
                            select(selected.filter((id) => id !== item.id));
                            await reload();
                          }),
                        )}
                      </Box>
                    </Box>
                    <Checkbox
                      aria-label={"Select " + item.name}
                      checked={selected.includes(item.id)}
                      onChange={() =>
                        select(
                          selected.includes(item.id)
                            ? selected.filter((id) => id !== item.id)
                            : [...selected, item.id],
                        )
                      }
                    />
                  </Box>
                ))}
              </>
            )
          )}
        </>
      ) : (
        <>
          {account?.name && (
            <Text className="hint">
              {account?.hosted ? "Hosted library" : "Local server library"} ·
              Drafts and named copies sync automatically, including artwork and
              reviews. Downloads create a separate device copy.
            </Text>
          )}
          {!account && busy ? (
            <Text role="status">Loading account…</Text>
          ) : !account?.name ? (
            <Anchor href="/login">Sign in again</Anchor>
          ) : (
            <>
              {" "}
              <Box className="row">
                <Title order={3}>{account.name}</Title>
                <Button
                  className="subtle"
                  disabled={busy}
                  onClick={() => run(refresh)}
                >
                  Refresh
                </Button>
                <Anchor href="/settings">Settings</Anchor>
              </Box>
              <Title order={3}>On server</Title>
              {!account.projects.length && (
                <Text className="hint">No synced projects yet.</Text>
              )}
              {account.projects.map((item) => (
                <Box key={item.id} className="row">
                  <Text className="projectTitle">{item.name}</Text>
                  <Button
                    className="subtle"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const v: Saved = await requestLibrary({
                          action: "pull",
                          id: item.id,
                        });
                        const id = crypto.randomUUID();
                        await set(prefix + id, {
                          project: v.project,
                          thumb: v.thumb,
                          name: v.name,
                          id,
                          modified: Date.now(),
                        });
                        await reload();
                        say("Saved on this device");
                      })
                    }
                  >
                    Download copy
                  </Button>
                  {verify("remove" + item.id, "Delete", () =>
                    run(async () => {
                      await requestLibrary({ ...item, action: "remove" });
                      await refresh();
                    }),
                  )}
                </Box>
              ))}
              <Title order={3}>From this device</Title>
              {!list.length && (
                <Text className="hint">
                  Save a copy on the Device tab first.
                </Text>
              )}
              {list.map((item) => {
                const other = account.projects.find((r) => r.id === item.id);
                return (
                  <Box key={item.id} className="row">
                    <Text className="projectTitle">{item.name}</Text>
                    <CloudUpload />
                    {verify(
                      "sync" + item.id,
                      other ? "Replace on server" : "Upload",
                      () =>
                        run(async () => {
                          const result = await requestLibrary({
                            action: "push",
                            owner,
                            item,
                            id: item.id,
                            modified: other?.modified,
                          });
                          await set(prefix + item.id, {
                            ...item,
                            revision: result.modified,
                            pending: undefined,
                          });
                          await reload();
                          await refresh();
                          say("Project synced");
                        }),
                    )}
                  </Box>
                );
              })}
            </>
          )}
        </>
      )}
    </Modal>
  );
}
