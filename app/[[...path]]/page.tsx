import { redirect, notFound } from "next/navigation";
import { member } from "../api/library/member";
import { isAdmin } from "../api/admin/access";
import { destination, steps } from "../profile";
import { Landing, Auth } from "../Welcome";
import { Setup } from "../Setup";
import Home from "../Home";
import Studio from "../Studio";

export default async function Page({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  const path = (await params).path?.join("/") || "";
  // Missing static assets also reach this catch-all, outside Clerk's matcher.
  if (path.includes(".") || path.startsWith("_next")) notFound();
  if (path === "sign-up") redirect("/signup");
  if (path === "sign-in") redirect("/login");
  const authPage =
    path === "login" ||
    path === "signup" ||
    path === "forgot-username" ||
    path === "forgot-password";
  const m = await member();
  if (!m) {
    if (!path) return <Landing />;
    if (authPage) return <Auth key={path} mode={path} />;
    redirect("/login");
  }
  const target = destination(m);
  const index = steps.findIndex((s) => path === "onboarding/" + s);
  if (m.step < steps.length) {
    if (index < 0 || index > m.step) redirect(target);
    return <Setup key={path} member={m} index={index} />;
  }
  if (!path || index >= 0 || authPage) redirect(target);
  if (path === "settings")
    return <Setup member={m} index={-1} admin={await isAdmin()} />;
  if (/^editor(\/[a-z0-9-]{1,64})?$/.test(path))
    return (
      <Studio key={path} member={m} id={path.split("/")[1] || "default"} />
    );
  if (
    !["dashboard", "library", "templates", "monthly", "create"].includes(path)
  )
    notFound();
  return <Home key={path} path={path} member={m} />;
}
