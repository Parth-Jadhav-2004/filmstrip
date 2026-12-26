const allowed = [
  "images.metahub.space",
  "live.metahub.space",
  "image.tmdb.org",
  "a.ltrbxd.com",
];
export async function GET(request: Request) {
  try {
    const url = new URL(new URL(request.url).searchParams.get("src") || "");
    if (
      url.protocol !== "https:" ||
      !allowed.includes(url.hostname) ||
      url.port ||
      url.username ||
      url.password
    )
      return new Response(null, { status: 400 });
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(12000),
    ]);
    let r = await fetch(url, { redirect: "manual", signal });
    // Newer catalog images are served by MetaHub's live image host.
    if (r.status === 307 && url.hostname === "images.metahub.space") {
      url.hostname = "live.metahub.space";
      r = await fetch(url, { redirect: "error", signal });
    }
    const type = r.headers.get("content-type")?.split(";")[0] || "";
    if (
      !r.ok ||
      !/^image\/(png|jpeg|webp|avif)$/.test(type) ||
      Number(r.headers.get("content-length")) > 14e6
    )
      throw Error();
    return new Response(r.body, {
      headers: {
        "content-type": type,
        "cache-control": "public, max-age=86400",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
