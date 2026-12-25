import { redirect, notFound } from "next/navigation";
import { after } from "next/server";
import { member } from "../api/library/member";
import { recentProjects } from "../api/library/projects";
import { isAdmin } from "../api/admin/access";
import { destination, steps } from "../profile";
import { Onboarding } from "../AccountScreens";
import Workspace from "../Workspace";

export default async function Page({
  params,
}: {
  params: Promise<{ path: string[] }>;
}) {
  const path = (await params).path.join("/");
  // Missing static assets also reach this catch-all, outside Clerk's matcher.
  if (path.includes(".") || path.startsWith("_next")) notFound();
  if (path === "sign-up") redirect("/signup");
  if (path === "sign-in") redirect("/login");
  const m = await member(after);
  if (!m) redirect("/login");
  const target = destination(m);
  const index = steps.findIndex((s) => path === "onboarding/" + s);
  if (m.step < steps.length) {
    if (index < 0 || index > m.step) redirect(target);
    return <Onboarding key={m.owner} member={m} admin={await isAdmin()} />;
  }
  if (index >= 0) redirect(target);
  if (
    !/^editor(\/[a-z0-9-]{1,64})?$/.test(path) &&
    ![
      "settings",
      "dashboard",
      "library",
      "templates",
      "monthly",
      "create",
    ].includes(path)
  )
    notFound();
  const initialProjects =
    path === "dashboard" ? recentProjects(m.owner) : undefined;
  return (
    <Workspace
      key={m.owner}
      member={m}
      admin={await isAdmin()}
      initialProjects={initialProjects}
    />
  );
}
