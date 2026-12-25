"use client";
import Link from "next/link";
import {
  useState,
  useEffect,
  type ComponentProps,
  type ComponentType,
} from "react";

// Only use within one server-authorized catch-all page (guest, setup or
// workspace). A direct visit/new tab still goes through the server guard.
export function navigate(href: string) {
  if (location.pathname === href) return;
  window.history.pushState(null, "", href);
  window.scrollTo(0, 0);
}

export function SectionLink({
  href,
  onNavigate,
  ...props
}: ComponentProps<typeof Link> & { href: string }) {
  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onNavigate={
        onNavigate ??
        ((event) => {
          event.preventDefault();
          navigate(href);
        })
      }
    />
  );
}

// Import these browser-only screens on demand. Mount as soon as the module
// resolves, without a second Suspense transition after the URL changes.
export function clientScreen<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  label: string,
) {
  return function Screen(props: P) {
    const [View, show] = useState<ComponentType<P>>();
    const [failed, fail] = useState(false);
    useEffect(() => {
      let active = true;
      load().then(
        (module) => {
          if (active) show(() => module.default);
        },
        () => {
          if (active) fail(true);
        },
      );
      return () => {
        active = false;
      };
    }, []);
    if (failed)
      return (
        <div role="alert" className="boot">
          Couldn’t open {label}.{" "}
          <button onClick={() => location.reload()}>Reload</button>
        </div>
      );
    return View ? (
      <View {...props} />
    ) : (
      <div role="status" className="boot">
        Opening {label}…
      </div>
    );
  };
}

export function warmEditor() {
  void import("./Studio").catch(() => {});
}
