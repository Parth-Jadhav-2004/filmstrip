import { clerkMiddleware } from "@clerk/nextjs/server";
import { parsePublishableKey } from "@clerk/shared/keys";
import { NextRequest, NextResponse, type NextFetchEvent } from "next/server";

const authenticate = clerkMiddleware(async (auth, req) => {
  // Guest HTML is static. The private route resolves the member's actual
  // destination, including any unfinished setup, after Clerk verifies them.
  if (
    /^\/(?:login|signup|forgot-password|forgot-username)?$/.test(
      req.nextUrl.pathname,
    ) &&
    (await auth()).userId
  ) {
    if (req.nextUrl.pathname === "/" && req.method === "GET") {
      // Serve the authenticated page in this request, bypassing guest HTML.
      return NextResponse.rewrite(new URL("/dashboard", req.url), {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  // Guest tools read public media and feeds. Account archives, projects and
  // admin routes still require a session. The scheduler verifies its own token.
  const publicRead =
    req.method === "GET" &&
    ["/api/catalog", "/api/image", "/api/diary", "/api/review"].includes(
      req.nextUrl.pathname,
    );
  if (
    req.nextUrl.pathname.startsWith("/api/") &&
    !publicRead &&
    req.nextUrl.pathname !== "/api/diary/sync" &&
    req.nextUrl.pathname !== "/api/logout" &&
    !(await auth()).userId
  ) {
    return Response.json({ error: "Sign in again." }, { status: 401 });
  }
});

// Amplify blocks query strings over 2 KiB. Clerk development instances can
// return a full signed handshake even when the SDK requests a short nonce.
// In preview builds, let the SDK consume that callback before it reaches the browser.
const key = parsePublishableKey(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

export default async function proxy(req: NextRequest, event: NextFetchEvent) {
  const response = await authenticate(req, event);
  if (
    process.env.NODE_ENV !== "production" ||
    key?.instanceType !== "development" ||
    !response
  )
    return response;

  const location = response.headers.get("location");
  if (!location) return response;
  const handshake = new URL(location, req.url);
  if (
    handshake.origin !== `https://${key.frontendApi}` ||
    handshake.pathname !== "/v1/client/handshake"
  )
    return response;

  try {
    // Only contact the configured Clerk host. Never follow a redirect or
    // forward the incoming request's cookies or authorization header.
    const result = await fetch(handshake, {
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    const callback = result.headers.get("location");
    const destination = handshake.searchParams.get("redirect_url");
    if (result.status === 307 && callback && destination) {
      const returned = new URL(callback);
      const url = new URL(destination);
      const token = returned.searchParams.get("__clerk_handshake");
      if (
        token &&
        returned.origin === url.origin &&
        returned.pathname === url.pathname
      ) {
        // Clerk can reorder query parameters. Preserve the original request
        // and take only the signed value from the upstream redirect.
        url.searchParams.set("__clerk_handshake", token);
        const verified = await authenticate(
          new NextRequest(url, { headers: req.headers }),
          event,
        );
        if (verified?.headers.get("location") === destination) {
          for (const cookie of response.headers.getSetCookie())
            verified.headers.append("set-cookie", cookie);
          return verified;
        }
      }
    }
  } catch {
    // Never include URLs or session material in errors.
  }
  return new Response("Sign-in is temporarily unavailable. Please try again.", {
    status: 503,
    headers: { "Cache-Control": "no-store" },
  });
}

export const config = {
  matcher: [
    // Amplify evaluates these before the CDN cache. Only the five static
    // guest pages can skip compute, and only on a clean visit. Keep Clerk
    // callbacks, session refreshes and authenticated redirects on the proxy.
    "/((?!$|(?:login|signup|forgot-password|forgot-username)/?$|_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    {
      source: "/:guest(login|signup|forgot-password|forgot-username)?",
      has: [{ type: "header", key: "cookie" }],
    },
    {
      source: "/:guest(login|signup|forgot-password|forgot-username)?",
      has: [{ type: "header", key: "authorization" }],
    },
    {
      source: "/:guest(login|signup|forgot-password|forgot-username)?",
      has: [{ type: "query", key: "__clerk_handshake" }],
    },
    {
      source: "/:guest(login|signup|forgot-password|forgot-username)?",
      has: [{ type: "query", key: "__clerk_handshake_nonce" }],
    },
    {
      source: "/:guest(login|signup|forgot-password|forgot-username)?",
      has: [{ type: "query", key: "__clerk_db_jwt" }],
    },
  ],
};
