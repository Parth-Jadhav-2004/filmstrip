"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Setup } from "./Setup";
import Workspace from "./Workspace";
import { readGuest } from "./guest";
import { identity, preferences } from "./profileSchemas";
import { steps, type Member } from "./profile";
import { LibraryError, requestLibrary } from "./libraryClient";
import { navigate } from "./navigation";
import type { Film } from "./model";

type Write = { action: string; owner: string; letterboxd?: string };
async function send(body: Write) {
  try {
    await requestLibrary(body, true);
  } catch (error) {
    if (error instanceof LibraryError && error.status < 500) throw error;
    await new Promise((resolve) => setTimeout(resolve, 700));
    await requestLibrary(body, true);
  }
}

export function Onboarding({
  member,
  admin,
}: {
  member: Member;
  admin: boolean;
}) {
  const path = usePathname();
  const index = steps.findIndex((step) => path === "/onboarding/" + step);
  const [profile, setProfile] = useState(member);
  const [suggestedHandle, suggest] = useState<string>();
  const [recovered, setRecovered] = useState(false);
  const [entries, setEntries] = useState<Film[]>();
  const queue = useRef<Write[]>([]);
  const running = useRef<Promise<void> | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const [complete, finish] = useState(false);
  const key = "filmstrip:" + member.owner + ":setup";

  // Keep unconfirmed choices in this tab. After a reload, let the user
  // review and submit them from the server's last confirmed step.
  useEffect(() => {
    if (!member.handle && member.step <= 1)
      suggest(readGuest().handle || undefined);
    try {
      const pending: Write[] = JSON.parse(sessionStorage.getItem(key) || "[]");
      let restored = member;
      for (const item of pending) {
        if (item.owner !== member.owner) continue;
        if (item.action === "profile")
          restored = { ...restored, ...identity.parse(item) };
        if (
          item.action === "letterboxd" &&
          typeof item.letterboxd === "string" &&
          /^[\w-]{0,40}$/.test(item.letterboxd)
        ) {
          suggest(item.letterboxd);
          setRecovered(true);
        }
        if (item.action === "preferences")
          restored = { ...restored, ...preferences.parse(item) };
      }
      if (restored !== member) {
        setProfile(restored);
        setRecovered(true);
      }
    } catch {}
  }, [key, member]);

  function remember() {
    try {
      if (queue.current.length)
        sessionStorage.setItem(key, JSON.stringify(queue.current));
      else sessionStorage.removeItem(key);
    } catch {}
  }

  function drain() {
    if (running.current) return running.current;
    setSaving(true);
    setFailure("");
    running.current = (async () => {
      try {
        while (queue.current.length) {
          await send(queue.current[0]);
          queue.current.shift();
          remember();
        }
      } catch (error) {
        setFailure(
          error instanceof LibraryError
            ? error.message
            : "Couldn’t save your progress. Check your connection.",
        );
        throw error;
      } finally {
        running.current = null;
        setSaving(false);
      }
    })();
    return running.current;
  }
  function retry() {
    void drain().catch(() => {});
  }
  function advance(next: Member, diary?: Film[]) {
    const fields =
      index === 0
        ? identity.parse(next)
        : index === 1
          ? { letterboxd: next.handle }
          : preferences.parse(next);
    if (index === 1) {
      setEntries(diary);
      suggest(undefined);
    }
    setProfile({
      ...next,
      ...(index === 0 ? identity.parse(next) : {}),
      step: Math.max(next.step, index + 1),
    });
    queue.current.push({
      owner: member.owner,
      action: steps[index],
      ...fields,
    });
    remember();
    retry();
    navigate("/onboarding/" + steps[index + 1]);
  }
  async function done(id: string | null) {
    if (queue.current.length) await drain();
    await send({ owner: member.owner, action: "preview" });
    window.history.replaceState(null, "", id ? "/editor/" + id : "/dashboard");
    window.scrollTo(0, 0);
    setProfile((current) => ({ ...current, step: steps.length }));
    finish(true);
  }

  useEffect(() => {
    if (
      complete &&
      index >= 0 &&
      window.location.pathname.startsWith("/onboarding/")
    )
      window.history.replaceState(null, "", "/dashboard");
  }, [complete, index]);
  if (complete) return <Workspace member={profile} admin={admin} />;
  if (index < 0) return null;
  return (
    <Setup
      key={index + ":" + recovered + ":" + (index === 1 ? suggestedHandle : "")}
      member={profile}
      index={index}
      onboarding={{
        advance,
        done,
        retry,
        failure,
        saving,
        entries,
        suggestedHandle: index === 1 ? suggestedHandle : undefined,
      }}
    />
  );
}
