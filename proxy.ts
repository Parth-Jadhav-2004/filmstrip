import { clerkMiddleware } from "@clerk/nextjs/server";

export default clerkMiddleware(async (auth, req) => {
  // The diary scheduler authenticates its own bearer token.
  if (
    req.nextUrl.pathname.startsWith("/api/") &&
    req.nextUrl.pathname !== "/api/diary/sync" &&
    req.nextUrl.pathname !== "/api/logout" &&
    !(await auth()).userId
  ) {
    return Response.json({ error: "Sign in again." }, { status: 401 });
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
