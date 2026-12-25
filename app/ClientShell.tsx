"use client";
import { useEffect, type ReactNode } from "react";
import { preconnect } from "react-dom";

export function ClientShell({
  children,
  clerkHost,
}: {
  children: ReactNode;
  clerkHost?: string;
}) {
  // Clerk's credentialed API requests use a separate connection from its
  // anonymous script download. Start that connection during HTML parsing.
  if (clerkHost)
    preconnect("https://" + clerkHost, { crossOrigin: "use-credentials" });
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === "filmstrip-signout") location.reload();
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) location.reload();
    }
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", resume);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", resume);
    };
  }, []);
  // The on-screen keyboard can reduce the visible area without changing dvh.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    function fit() {
      if (!viewport || viewport.scale !== 1) return;
      root.style.setProperty("--visible-height", viewport.height + "px");
      root.style.setProperty("--visible-top", viewport.offsetTop + "px");
      const keyboard = window.innerHeight - viewport.height > 110;
      root.toggleAttribute("data-keyboard", keyboard);
      if (
        keyboard &&
        document.activeElement?.matches(
          ".panel :is(input,textarea), .dialog-body :is(input,textarea)",
        )
      )
        document.activeElement.scrollIntoView({ block: "nearest" });
    }
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);
  return children;
}
