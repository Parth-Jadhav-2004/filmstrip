"use client";
import { createDiary } from "./diary";
import { usePathname } from "next/navigation";
import { useState, useMemo } from "react";
import { navigate, clientScreen } from "./navigation";
import Home from "./Home";
import { Setup } from "./Setup";
import type { Member } from "./profile";

const Studio = clientScreen(() => import("./Studio"), "editor");

export default function Workspace({
  member,
  admin,
}: {
  member: Member;
  admin: boolean;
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
  const path = usePathname().slice(1).replace(/\/$/, "");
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
