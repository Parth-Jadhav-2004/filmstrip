import { parse, type DefaultTreeAdapterMap } from "parse5";
import { publicFeed } from "../diary/feed";
import { blank, type Film } from "../../model";

function metadata(node: DefaultTreeAdapterMap["node"]): string | undefined {
  if (
    "tagName" in node &&
    node.tagName === "script" &&
    node.attrs.some(
      (a) => a.name === "type" && a.value === "application/ld+json",
    )
  ) {
    const body = node.childNodes[0];
    if (body && "value" in body && /"@type"\s*:\s*"Review"/.test(body.value))
      return body.value.slice(
        body.value.indexOf("{"),
        body.value.lastIndexOf("}") + 1,
      );
  }
  if ("childNodes" in node)
    for (const child of node.childNodes) {
      const found = metadata(child);
      if (found) return found;
    }
}
export async function GET(req: Request) {
  try {
    let url = new URL(new URL(req.url).searchParams.get("url") || "");
    // A redirect can change the review slug without changing the diary.
    let diary: { user: string; films: Film[] } | undefined;
    for (let i = 0; i < 4; i++) {
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.port ||
        url.username ||
        url.password
      )
        break;
      const short =
        url.hostname === "boxd.it" && /^\/[a-zA-Z0-9]+\/?$/.test(url.pathname);
      const review = /^\/([\w-]{1,40})\/film\/[\w-]+(?:\/\d+)?\/?$/.exec(
        url.pathname,
      );
      if (
        !short &&
        (!review ||
          !["www.letterboxd.com", "letterboxd.com"].includes(url.hostname))
      )
        break;
      const base = "https://" + url.hostname + url.pathname;
      const user = review?.[1] || "";
      if (user) {
        if (diary?.user !== user) {
          diary = undefined;
          const feed = await publicFeed(user, "diary");
          if (Array.isArray(feed)) diary = { user, films: feed };
        }
        const match = diary?.films.find(
          (f) =>
            f.link &&
            new URL(f.link).pathname.replace(/\/$/, "") ===
              url.pathname.replace(/\/$/, ""),
        );
        if (match) return Response.json([match]);
      }
      const res = await fetch(base, {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(9000),
      });
      const redirect = res.headers.get("location");
      if (redirect && res.status >= 300 && res.status < 400) {
        url = new URL(redirect, base);
        continue;
      }
      if (!res.ok || short) break;
      const html = await res.text();
      if (html.length > 4e6) break;
      const data = JSON.parse(metadata(parse(html)) || "{}");
      const item = data.itemReviewed;
      if (!item?.name || data["@type"] !== "Review") break;
      const poster =
        typeof item.image === "string" &&
        item.image.startsWith("https://a.ltrbxd.com/")
          ? item.image
          : "";
      return Response.json([
        {
          ...blank,
          user,
          title: item.name,
          year: String(item.dateCreated || "").slice(0, 4),
          review: data.reviewBody || data.description || "",
          link: base,
          date: String(data.datePublished || "").slice(0, 10),
          rating: Number(data.reviewRating?.ratingValue) || 0,
          poster,
          posters: poster ? [poster] : [],
        },
      ]);
    }
  } catch {}
  return Response.json(
    { error: "Could not load that public review. Try reviews.csv." },
    { status: 400 },
  );
}
