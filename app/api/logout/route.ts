import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

// Native form submission still works before hydration or without JavaScript.
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (
    !origin ||
    origin !== req.nextUrl.protocol + "//" + req.headers.get("host") ||
    req.headers.get("content-type")?.split(";")[0] !==
      "application/x-www-form-urlencoded" ||
    (await req.text()) !== "action=logout"
  ) {
    return new Response(null, { status: 403 });
  }
  const { sessionId } = await auth();
  if (sessionId) await (await clerkClient()).sessions.revokeSession(sessionId);
  const response = NextResponse.redirect(new URL("/login", origin), 303);
  for (const { name } of req.cookies.getAll()) {
    if (/^__session(?:_|$)/.test(name)) response.cookies.delete(name);
  }
  return response;
}
