import { get, getMany, keys, update } from "idb-keyval";
import { requestLibrary, LibraryError } from "./libraryClient";
import type { Project } from "./model";
import { draftKey, projectPrefix } from "./profile";

export type CloudRecord = { id: string; name: string; modified: number };
export type LocalItem = {
  project: Project;
  modified: number;
  version?: number;
  name?: string;
  thumb?: string;
  revision?: number;
  pending?: string;
  styles?: Record<string, Project["style"]>;
};

function keyFor(owner: string, id: string, draft: boolean) {
  return (draft ? draftKey(owner) + ":" : projectPrefix(owner)) + id;
}

// Don't deserialize other accounts' projects (including full uploaded artwork)
// just to find the records for this view.
export async function localEntries<T>(owner: string, includeDrafts = false) {
  const copies = projectPrefix(owner);
  const drafts = draftKey(owner) + ":";
  const wanted = (await keys()).filter(
    (k): k is string =>
      typeof k === "string" &&
      (k.startsWith(copies) ||
        (includeDrafts &&
          (k.startsWith(drafts) ||
            k === "filmstrip-v1" ||
            k.startsWith("filmstrip-project-")))),
  );
  if (!wanted.length) return [];
  const values = await getMany<T>(wanted);
  const result: [string, T][] = [];
  values.forEach((v, i) => {
    if (v) result.push([wanted[i], v]);
  });
  return result;
}

export async function openDraft(
  owner: string,
  id: string,
  checkedRevision?: number,
) {
  const key = keyFor(owner, id, true);
  const local = await get<LocalItem>(key);
  // A fresh library listing already checked this exact cloud revision.
  // Direct URLs and stale listings still need a server check.
  if (
    local &&
    (local.pending || !local.revision || local.revision === checkedRevision)
  )
    return local;
  try {
    const pull = {
      action: "pull",
      owner,
      id,
      draft: true,
      withRevision: true,
    };
    const revision = local?.revision ?? 0;
    const ifRevision =
      local?.project && Number.isSafeInteger(revision) && revision > 0
        ? revision
        : undefined;
    let result = await requestLibrary({ ...pull, ifRevision });
    if (result.unchanged === true) {
      // Another tab may have edited or deleted the draft during the pull.
      if (ifRevision && result.revision === ifRevision)
        return await get<LocalItem>(key);
      result = await requestLibrary(pull);
    }
    if (!result.item?.project) throw Error("Invalid draft response.");
    const draft: LocalItem = { ...result.item, revision: result.revision };
    await update<LocalItem>(key, (latest) => {
      // Abort the write if the device copy changed while downloading.
      if (
        latest?.pending ||
        (!local && latest) ||
        latest?.revision !== local?.revision
      )
        throw Error("Device draft changed.");
      return draft;
    });
    return draft;
  } catch (e) {
    const latest = await get<LocalItem>(key).catch(() => local);
    if (latest?.pending) return latest;
    if (e instanceof LibraryError && e.status === 404) return undefined;
    if (!latest && !local) throw e;
    return latest;
  }
}

// Commit to this device first. A pending edit survives navigation or an offline session.
export function saveLocal(
  owner: string,
  id: string,
  draft: boolean,
  item: LocalItem,
) {
  return update<LocalItem>(keyFor(owner, id, draft), (current) => ({
    ...item,
    revision: current?.revision,
    pending: crypto.randomUUID(),
  }));
}

export async function syncItem(owner: string, id: string, draft: boolean) {
  const key = keyFor(owner, id, draft);
  async function send() {
    const current = await get<LocalItem>(key);
    if (!current?.pending) return;
    const { revision, pending, project, ...rest } = current;
    const name = (
      rest.name ||
      (project.grid ? project.heading : project.films[0].title) ||
      "Untitled"
    ).slice(0, 80);
    const item = { ...rest, id, project, name, edit: pending };
    let next: number;
    try {
      const result = await requestLibrary({
        action: "push",
        owner,
        id,
        draft,
        item,
        modified: revision,
      });
      next = result.modified;
    } catch (e) {
      if (!(e instanceof LibraryError) || e.status !== 409) throw e;
      // A successful save may have lost its response when the tab closed.
      const remote = await requestLibrary({
        action: "pull",
        owner,
        id,
        draft,
        withRevision: true,
      });
      if (remote.item.edit !== pending) throw e;
      next = remote.revision;
    }
    await update<LocalItem | undefined>(key, (latest) => {
      if (!latest || latest.revision !== revision) return latest;
      return {
        ...latest,
        revision: next,
        pending: latest.pending === pending ? undefined : latest.pending,
      };
    });
  }
  // Serialize uploads across editor tabs without delaying local keystrokes.
  return navigator.locks ? navigator.locks.request(key, send) : send();
}

export function syncWarning(error: unknown) {
  if (error instanceof LibraryError) {
    if (error.status === 409 || error.status === 404)
      return "The cloud copy changed. Your edits are on this device. Save a new copy in Projects.";
    if (error.status === 413)
      return "Saved locally. This project is too large to sync.";
  }
  return "Saved locally. Cloud sync will retry when you reconnect or reopen the library.";
}
