"use client";
import { Modal } from "./controls";
import { Button } from "./ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import {
  ArrowLeft,
  ArrowRight,
  House,
  LibraryBig,
  Plus,
  UserRound,
  LayoutTemplate,
  LogOut,
} from "lucide-react";
import { useClerk } from "@clerk/nextjs";
import { useState } from "react";
import { draftKey, type Member } from "./profile";
import { set } from "idb-keyval";
import type { Project } from "./model";
export function Brand() {
  return (
    <a className="wordmark" href="/">
      <img width={30} height={28} src="/filmstrip.svg" alt="" />
      Filmstrip
    </a>
  );
}
export function Portrait({ m }: { m: Member }) {
  return (
    <Avatar className="portrait">
      <AvatarImage src={m.avatar || undefined} alt="" />
      <AvatarFallback>{m.display[0]?.toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}
export function Bar({ m, path }: { m: Member; path: string }) {
  const items = [
    ["dashboard", "Home", House],
    ["create", "Create", Plus],
    ["library", "Library", LibraryBig],
    ["templates", "Templates", LayoutTemplate],
    ["settings", "Profile", UserRound],
  ] as const;
  return (
    <header className="mast">
      <Brand />
      <nav className="destinations" aria-label="Studio">
        {items.map(([route, label, Icon]) => (
          <a
            href={"/" + route}
            key={route}
            aria-current={path === route ? "page" : undefined}
          >
            <Icon />
            {label}
          </a>
        ))}
      </nav>
      <a className="profileLink" href="/settings">
        <Portrait m={m} />
        <span>{m.display}</span>
      </a>
    </header>
  );
}
export function SignOut() {
  const { loaded, signOut } = useClerk();
  const { busy, run, error } = useTask();
  return (
    <form
      method="post"
      action="/api/logout"
      onSubmit={(event) => {
        if (!loaded) return;
        event.preventDefault();
        run(async () => {
          await signOut({ redirectUrl: "/login" });
          try {
            localStorage.setItem("filmstrip-signout", String(Date.now()));
          } catch {}
        });
      }}
    >
      <input type="hidden" name="action" value="logout" />
      {error}
      <Button type="submit" disabled={busy} variant="ghost">
        <LogOut />
        Sign out
      </Button>
    </form>
  );
}
export function useConfirmation() {
  const [pending, set] = useState<{
    title: string;
    detail: string;
    resolve: (v: boolean) => void;
  }>();
  function confirm(title: string, detail: string) {
    return new Promise<boolean>((resolve) => set({ title, detail, resolve }));
  }
  function finish(value: boolean) {
    pending?.resolve(value);
    set(undefined);
  }
  const prompt = pending ? (
    <Modal title={pending.title} close={() => finish(false)}>
      <p>{pending.detail}</p>
      <div className="actions">
        <Button variant="outline" onClick={() => finish(false)}>
          Cancel
        </Button>
        <Button className="primary" onClick={() => finish(true)}>
          Confirm
        </Button>
      </div>
    </Modal>
  ) : null;
  return { confirm, prompt };
}
export function useTask() {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, fail, error: error ? <p role="alert">{error}</p> : null };
}
export async function saveDraft(m: Member, project: Project) {
  const id = crypto.randomUUID();
  await set(draftKey(m.owner) + ":" + id, {
    project,
    version: 2,
    modified: Date.now(),
  });
  return id;
}
export async function launch(m: Member, project: Project) {
  const id = await saveDraft(m, project);
  location.assign("/editor/" + id);
}
const prints = [
  ["b0", "2049", "Cinema", "01"],
  ["b2", "K", "Editorial", "02"],
  ["p3", "REPLICANT", "Archive", "03"],
];
export function Prints({ compact = false }: { compact?: boolean }) {
  const [pos, move] = useState(0);
  return (
    <section
      className={"showcase" + (compact ? " compact" : "")}
      aria-label="Poster examples"
    >
      <div className="prints">
        {[-1, 1, 0].map((delta) => {
          const i = (pos + delta + 3) % 3,
            [key, title, style, num] = prints[i];
          return (
            <figure key={key} className={"print paper" + i + " slot" + delta}>
              <img src={"/film/" + key + ".jpg"} alt="" />
              <div className="printTop">
                <span>Blade Runner</span>
                <span>№ {num}</span>
              </div>
              <b>{title}</b>
              <figcaption>
                Denis Villeneuve <span>2017</span>
              </figcaption>
            </figure>
          );
        })}
      </div>
      {!compact && (
        <div className="printControls">
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous example"
            onClick={() => move((pos + 2) % 3)}
          >
            <ArrowLeft />
          </Button>
          <span aria-live="polite">
            {prints[pos][2]}
            <small>{pos + 1} / 3</small>
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next example"
            onClick={() => move((pos + 1) % 3)}
          >
            <ArrowRight />
          </Button>
        </div>
      )}
    </section>
  );
}
