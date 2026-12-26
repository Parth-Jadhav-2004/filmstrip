"use client";
import { createDiary } from "./diary";
import { usePathname } from "next/navigation";
import { useState, useMemo, useEffect, useRef } from "react";
import type { InitialProjects } from "./api/library/projects";
import { navigate, clientScreen } from "./navigation";
import Home, { type LibraryCache } from "./Home";
import { Setup } from "./AccountScreens";
import { guestOwner, type Member } from "./profile";
import { GuestDiary, readGuest, writeGuest } from "./guest";

const Studio = clientScreen(() => import("./Studio"), "editor");

export default function Workspace({
  member,
  admin,
  initialProjects,
}: {
  member: Member;
  admin: boolean;
  initialProjects?: InitialProjects;
}) {
  const [profile, setProfile] = useState(member);
  const guest = member.owner === guestOwner;
  const [ready, setReady] = useState(!guest);
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    if (!guest) return;
    setProfile(readGuest());
    setReady(true);
  }, [guest]);
  function saveProfile(next: Member) {
    setProfile(next);
    if (guest) {
      try {
        writeGuest(next);
        setTemporary(false);
      } catch {
        setTemporary(true);
      }
    }
  }
  function remember(handle: string) {
    if (!profile.handle && /^[\w-]{1,40}$/.test(handle))
      saveProfile({ ...profile, handle });
  }
  if (!ready)
    return (
      <div role="status" className="boot">
        Opening studio…
      </div>
    );
  return (
    <GuestDiary.Provider value={guest ? remember : null}>
      {temporary && (
        <p role="alert">
          Browser storage unavailable. Profile changes will be lost on reload.
        </p>
      )}
      <Screens
        profile={profile}
        admin={admin}
        initialProjects={initialProjects}
        saveProfile={saveProfile}
      />
    </GuestDiary.Provider>
  );
}

function Screens({
  profile,
  admin,
  initialProjects,
  saveProfile,
}: {
  profile: Member;
  admin: boolean;
  initialProjects?: InitialProjects;
  saveProfile: (profile: Member) => void;
}) {
  const flow = useMemo(
    () => createDiary(profile.handle),
    [profile.handle, profile.owner],
  );
  const [verified, verify] = useState<{
    id: string;
    revision?: number;
    at: number;
  }>();
  const path = usePathname().slice(1).replace(/\/$/, "") || "dashboard";
  useEffect(() => {
    if (location.pathname === "/") history.replaceState(null, "", "/dashboard");
  }, []);
  // Never replay the opening snapshot after editing or switching screens.
  const [opening, setOpening] = useState(initialProjects);
  // Keep the last confirmed list across editor visits for offline recovery.
  // Workspace is keyed by account and never retains the projects themselves.
  const confirmed = useRef<LibraryCache | null>(null);
  useEffect(() => {
    if (path !== "dashboard") setOpening(undefined);
  }, [path]);
  if (path === "settings")
    return (
      <Setup
        member={profile}
        admin={admin}
        onSettings={saveProfile}
        index={-1}
      />
    );
  if (path === "editor" || path.startsWith("editor/"))
    return (
      <Studio
        flow={flow}
        checked={verified}
        key={path}
        member={profile}
        id={path.split("/")[1] || "default"}
      />
    );
  return (
    <Home
      confirmed={confirmed}
      initialProjects={opening}
      flow={flow}
      member={profile}
      path={path}
      openDraft={(id, revision) => {
        verify({ id, revision, at: Date.now() });
        navigate("/editor/" + id);
      }}
    />
  );
}
