"use client";
import { SectionLink, navigate, warmEditor } from "./navigation";
import dynamic from "next/dynamic";
import { Button } from "./ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import {
  House,
  LibraryBig,
  Plus,
  UserRound,
  LayoutTemplate,
  LogOut,
} from "lucide-react";
import { useClerk } from "@clerk/nextjs";
import { useState } from "react";
import { guestOwner, type Member } from "./profile";
import { saveLocal } from "./cloud";
import type { Project } from "./model";
import { Brand, useTask } from "./shared";
export { Brand, useTask };
const Modal = dynamic(() => import("./controls").then((m) => m.Modal));
export function Portrait({ m }: { m: Member }) {
  return (
    <Avatar className="portrait">
      <AvatarImage src={m.avatar || undefined} alt="" />
      <AvatarFallback>
        {m.owner === guestOwner && (!m.display || m.display === "Guest") ? (
          <UserRound aria-hidden size={19} />
        ) : (
          m.display[0]?.toUpperCase()
        )}
      </AvatarFallback>
    </Avatar>
  );
}
export function Bar({ m, path }: { m: Member; path: string }) {
  const local = m.owner === guestOwner;
  const items = [
    ["dashboard", "Home", House],
    ["library", "Library", LibraryBig],
    ["create", "Create", Plus],
    ["templates", "Templates", LayoutTemplate],
    ["settings", "Profile", UserRound],
  ] as const;
  return (
    <header className="mast">
      <Brand section="workspace" />
      <nav className="destinations" aria-label="Studio">
        {items.map(([route, label, Icon]) => (
          <SectionLink
            href={"/" + route}
            aria-label={label}
            key={route}
            aria-current={path === route ? "page" : undefined}
          >
            {route === "settings" ? (
              <>
                <span className="navPortrait" aria-hidden>
                  <Portrait m={m} />
                </span>
                <Icon />
              </>
            ) : (
              <Icon />
            )}
            <span>{label}</span>
          </SectionLink>
        ))}
      </nav>
      <SectionLink
        className="profileLink"
        href="/settings"
        aria-label={local ? "Profile" : "Profile for " + m.display}
        aria-current={path === "settings" ? "page" : undefined}
      >
        <Portrait m={m} />
        <span>{local ? "Profile" : m.display}</span>
      </SectionLink>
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
    label: string;
    destructive: boolean;
    resolve: (v: boolean) => void;
  }>();
  function confirm(
    title: string,
    detail: string,
    label = "Confirm",
    destructive = false,
  ) {
    return new Promise<boolean>((resolve) =>
      set({ title, detail, label, destructive, resolve }),
    );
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
        <Button
          className={pending.destructive ? "dangerAction" : "primary"}
          onClick={() => finish(true)}
        >
          {pending.label}
        </Button>
      </div>
    </Modal>
  ) : null;
  return { confirm, prompt };
}
export async function saveDraft(m: Member, project: Project) {
  const id = crypto.randomUUID();
  await saveLocal(m.owner, id, true, {
    project,
    version: 2,
    modified: Date.now(),
  });
  return id;
}
export async function launch(m: Member, project: Project) {
  warmEditor();
  const id = await saveDraft(m, project);
  navigate("/editor/" + id);
}
