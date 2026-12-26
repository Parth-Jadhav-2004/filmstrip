import { createStore, get, set, promisifyRequest, update } from "idb-keyval";
import { requestLibrary, LibraryError } from "./libraryClient";
import type { Project } from "./model";
import { draftKey, guestOwner, projectPrefix } from "./profile";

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

// Use idb-keyval's default database and store for range queries.
const deviceStore = createStore("keyval-store", "keyval");

function prefixRange(prefix: string) {
  // Advance the final separator (":" or "-") to include even IDs starting with \uffff.
  const next = String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
  return IDBKeyRange.bound(prefix, prefix.slice(0, -1) + next, false, true);
}

export async function localEntries<T>(owner: string, includeDrafts = false) {
  // Keep ranges in IndexedDB key order without scanning other accounts.
  const ranges = [prefixRange(projectPrefix(owner))];
  if (includeDrafts) {
    ranges.unshift(prefixRange(draftKey(owner) + ":"));
    if (owner !== guestOwner)
      ranges.unshift(
        prefixRange("filmstrip-project-"),
        IDBKeyRange.only("filmstrip-v1"),
      );
  }
  return deviceStore("readonly", async (store) => {
    const reads = ranges.map((range) => ({
      keys: store.getAllKeys(range),
      values: store.getAll(range),
    }));
    await promisifyRequest(store.transaction);
    const result: [string, T][] = [];
    for (const read of reads) {
      const keys = read.keys.result as string[];
      read.values.result.forEach((value, i) => {
        if (value) result.push([keys[i], value]);
      });
    }
    return result;
  });
}

// Check just the keys until the member consents. Commit the new projects and
// their import markers together, so a retry or another tab cannot duplicate them.
export async function guestProjects(owner: string, copy = false) {
  if (owner === guestOwner) return false;
  const marker = "filmstrip:" + owner + ":guest-imports";
  return deviceStore(copy ? "readwrite" : "readonly", async (store) => {
    const history = store.get(marker);
    const groups = [true, false].map((draft) => ({
      draft,
      keys: store.getAllKeys(prefixRange(keyFor(guestOwner, "", draft))),
    }));
    let available = false;
    // IndexedDB processes requests in order within this transaction.
    groups[1].keys.onsuccess = () => {
      const imported = new Set<string>(history.result);
      for (const { draft, keys } of groups) {
        for (const key of keys.result as string[]) {
          if (imported.has(key)) continue;
          available = true;
          if (!copy) return;
          const read = store.get(key);
          read.onsuccess = () => {
            const item: LocalItem = read.result;
            if (!item?.project) return;
            const id = crypto.randomUUID();
            store.add(
              {
                ...item,
                id,
                revision: undefined,
                pending: crypto.randomUUID(),
              },
              keyFor(owner, id, draft),
            );
          };
          imported.add(key);
        }
      }
      if (copy && available) store.put([...imported], marker);
    };
    await promisifyRequest(store.transaction);
    return available;
  });
}

export async function openDraft(
  owner: string,
  id: string,
  checkedRevision?: number,
) {
  const key = keyFor(owner, id, true);
  const local = await get<LocalItem>(key);
  if (owner === guestOwner) return local;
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
  if (owner === guestOwner) return set(keyFor(owner, id, draft), item);
  return update<LocalItem>(keyFor(owner, id, draft), (current) => ({
    ...item,
    revision: current?.revision,
    pending: crypto.randomUUID(),
  }));
}

export async function syncItem(owner: string, id: string, draft: boolean) {
  if (owner === guestOwner) return;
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
