"use client";
import { createDiary } from "./diary";
import { usePathname } from "next/navigation";
import { useState, useMemo, useEffect } from "react";
import type { InitialProjects } from "./api/library/projects";
import { navigate, clientScreen } from "./navigation";
import Home from "./Home";
import { Setup } from "./AccountScreens";
import type { Member } from "./profile";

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
  useEffect(() => {
    if (path !== "dashboard") setOpening(undefined);
  }, [path]);
  if (path === "settings")
    return (
      <Setup
        member={profile}
        admin={admin}
        onSettings={setProfile}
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
