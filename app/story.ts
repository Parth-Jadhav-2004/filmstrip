import { Util } from "konva/lib/Util";
import { art, type Film } from "./model";
import { api } from "./diary";

export type Layout = "Auto" | "Spotlight" | "Grid" | "Calendar";
export type Card = { films: Film[]; layout: Exclude<Layout, "Auto"> };
export function paginate(log: Film[], choice: Layout): Card[] {
  if (!log.length) return [];
  const layout =
    choice === "Auto" ? (log.length <= 10 ? "Spotlight" : "Grid") : choice;
  if (layout === "Calendar") return [{ films: log, layout }];
  const pages = Math.ceil(log.length / (layout === "Spotlight" ? 10 : 20));
  // Balanced pages keep a 21st watch from getting a slide all to itself.
  return Array.from({ length: pages }, (_, i) => ({
    layout,
    films: log.slice(
      Math.ceil((i * log.length) / pages),
      Math.ceil(((i + 1) * log.length) / pages),
    ),
  }));
}

export function visibleFilms(card: Card) {
  if (card.layout !== "Calendar") return card.films;
  // The calendar draws only the first poster on each day.
  const dates = new Set<string>();
  return card.films.filter((film) => {
    if (dates.has(film.date)) return false;
    dates.add(film.date);
    return true;
  });
}

export type Artwork = {
  poster?: HTMLImageElement;
  zoom?: number;
  horizontal?: number;
  vertical?: number;
};
export type PosterHit = {
  film: Film;
  x: number;
  y: number;
  w: number;
  h: number;
};
export async function loadPoster(url: string) {
  if (!url) return;
  const img = Util.createImageElement();
  img.src = art(
    url.replace("image.tmdb.org/t/p/w780/", "image.tmdb.org/t/p/w342/"),
  );
  try {
    await img.decode();
    return img;
  } catch {
    return;
  }
}
async function resolve(film: Film): Promise<Artwork> {
  let poster = await loadPoster(film.poster);
  if (poster) return { poster };
  try {
    const rows: Film[] = await api(
      "catalog?q=" + encodeURIComponent(film.title),
    );
    const match =
      rows.find((r) => film.id && r.id === film.id && r.type === "movie") ||
      rows.find(
        (r) =>
          r.type === "movie" &&
          r.year === film.year &&
          r.title.localeCompare(film.title, "en", { sensitivity: "base" }) ===
            0,
      );
    if (match) poster = await loadPoster(match.poster);
  } catch {}
  return { poster };
}
export async function artwork(
  films: Film[],
  cache: Map<string, Promise<Artwork>>,
  signal: AbortSignal,
  progress: (n: number, images: ReadonlyMap<Film, Artwork>, film: Film) => void,
) {
  const images = new Map<Film, Artwork>();
  let next = 0;
  async function worker() {
    while (next < films.length && !signal.aborted) {
      const film = films[next++];
      const key = JSON.stringify([film.title, film.year, film.poster]);
      if (!cache.has(key)) cache.set(key, resolve(film));
      const image = await cache.get(key)!;
      if (signal.aborted) return;
      images.set(film, image);
      progress(images.size, images, film);
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, films.length) }, worker));
  return images;
}

export const defaultColors = { background: "#101010", accent: "#ffc857" };
function rgb(hex: string) {
  return [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16));
}
function mix(a: string, b: string, weight: number) {
  const target = rgb(b);
  return (
    "#" +
    rgb(a)
      .map((v, i) =>
        Math.round(v + (target[i] - v) * weight)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
function foreground(hex: string) {
  const [r, g, b] = rgb(hex);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#101010" : "#fffaf1";
}
const serif = "DM Serif Display",
  sans = "DM Sans Variable",
  mono = "Space Mono";
export function drawStory(
  card: Card,
  log: Film[],
  images: Map<Film, Artwork>,
  opts: {
    month: string;
    credit: string;

    page: number;
    total: number;
    ratings: boolean;
    colors: typeof defaultColors;
    hits?: PosterHit[];
  },
) {
  const { month, page, total, credit, ratings } = opts;
  const { films, layout } = card;
  const { background: ink, accent } = opts.colors;
  const ivory = foreground(ink),
    muted = mix(ink, ivory, 0.68),
    tint = mix(ink, accent, 0.14);
  const locale = "en";
  const [year, num] = month.split("-").map(Number);
  const date = new Date(year, num - 1, 1);
  const name = date.toLocaleString(locale, { month: "long" });
  const canvas = Util.createCanvasElement();
  canvas.width = 1080;
  canvas.height = 1920;
  const c = canvas.getContext("2d")!;
  const left = 68,
    right = 1012,
    width = 944;
  function rect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    r = 0,
  ) {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  }
  function text(
    str: string,
    x: number,
    y: number,
    sz: number,
    font = sans,
    color = ivory,
    align: CanvasTextAlign = "left",
    max = width,
    weight = 400,
  ) {
    c.font = weight + " " + sz + 'px "' + font + '"';
    const actual = Math.min(
      sz,
      (sz * max) / Math.max(1, c.measureText(str).width),
    );
    c.font = weight + " " + actual + 'px "' + font + '"';
    c.textAlign = align;
    c.textBaseline = "middle";
    c.fillStyle = color;
    c.fillText(str, x, y);
  }
  function cover(
    img: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number,
    framing?: Artwork,
  ) {
    const scale =
      (Math.max(w / img.width, h / img.height) * (framing?.zoom ?? 100)) / 100;
    c.drawImage(
      img,
      x + ((w - img.width * scale) * (framing?.horizontal ?? 50)) / 100,
      y + ((h - img.height * scale) * (framing?.vertical ?? 43)) / 100,
      img.width * scale,
      img.height * scale,
    );
  }
  function poster(
    f: Film,
    x: number,
    y: number,
    w: number,
    h: number,
    score = true,
  ) {
    opts.hits?.push({ film: f, x, y, w, h });
    c.save();
    c.beginPath();
    c.roundRect(x, y, w, h, 10);
    c.clip();
    const image = images.get(f)?.poster;
    if (image) cover(image, x, y, w, h, images.get(f));
    else {
      rect(x, y, w, h, tint);
      const words = f.title.split(" ");
      const mid = Math.ceil(words.length / 2);
      const lines = [
        words.slice(0, mid).join(" "),
        words.slice(mid).join(" "),
      ].filter(Boolean);
      lines.forEach((l, i) =>
        text(
          l,
          x + w / 2,
          y + h * 0.48 + (i - (lines.length - 1) / 2) * w * 0.18,
          w * 0.15,
          serif,
          ivory,
          "center",
          w * 0.86,
        ),
      );
    }
    if (score && ratings && f.rating) {
      rect(x + 9, y + h - 51, 94, 42, ink + "eb", 8);
      text("★", x + 29, y + h - 30, 26, sans, accent, "center");
      text(
        f.rating.toFixed(1),
        x + 70,
        y + h - 29,
        25,
        sans,
        ivory,
        "center",
        55,
        700,
      );
    }
    c.restore();
  }
  function grid(items: Film[], top: number, bottom: number, cols: number) {
    if (!items.length) return;
    const rows = Math.ceil(items.length / cols),
      gap = 16;
    const h = Math.min(
      (bottom - top - (rows - 1) * gap) / rows,
      ((width - (cols - 1) * gap) / cols) * 1.51,
    );
    const w = Math.min((width - (cols - 1) * gap) / cols, h * 0.88);
    const start = top + (bottom - top - rows * h - (rows - 1) * gap) / 2;
    items.forEach((f, i) => {
      const row = Math.floor(i / cols),
        count = Math.min(cols, items.length - row * cols);
      const x =
        (1080 - count * w - (count - 1) * gap) / 2 + (i % cols) * (w + gap);
      poster(f, x, start + row * (h + gap), w, h);
    });
  }
  const shade = c.createRadialGradient(900, 0, 0, 900, 0, 1530);
  shade.addColorStop(0, mix(ink, accent, 0.22));
  shade.addColorStop(0.65, ink);
  shade.addColorStop(1, ink);
  c.fillStyle = shade;
  c.fillRect(0, 0, 1080, 1920);
  // Retain headroom above the month and below the credit for Story controls.
  text(
    name[0].toUpperCase() + name.slice(1),
    left - 4,
    218,
    148,
    serif,
    ivory,
    "left",
    730,
  );
  text(String(year), right, 236, 56, mono, accent, "right");
  const days = new Set(log.map((f) => f.date)).size;
  const rated = log.filter((f) => f.rating > 0);
  const avg = rated.length
    ? (rated.reduce((a, b) => a + b.rating, 0) / rated.length).toFixed(1)
    : "";
  const watches = log.length === 1 ? "watch" : "watches";
  const stats = [
    log.length + " " + watches,
    days + " " + (days === 1 ? "day" : "days"),
    ratings && avg ? avg + " ★ average" : "",
  ].filter(Boolean);
  text(stats.join("   ·   "), left, 333, 38, sans, ivory, "left", width, 550);
  const top = 405,
    bottom = 1610;

  if (layout === "Calendar") {
    const start = (date.getDay() + 6) % 7;
    const length = new Date(year, num, 0).getDate(),
      weeks = Math.ceil((start + length) / 7);
    const pitch = (width + 12) / 7,
      cell = pitch - 12;
    const high = Math.min((bottom - top - 72) / weeks, cell * 1.62);
    const yy = top + (bottom - top - high * weeks - 70) / 2;
    for (let i = 0; i < 7; i++)
      text(
        new Date(2024, 0, i + 1).toLocaleDateString(locale, {
          weekday: "short",
        }),
        left + i * pitch + cell / 2,
        yy + 23,
        30,
        mono,
        accent,
        "center",
      );
    for (let d = 1; d <= length; d++) {
      const n = start + d - 1,
        x = left + (n % 7) * pitch,
        y = yy + 70 + Math.floor(n / 7) * high;
      const today = films.filter((f) => Number(f.date.slice(-2)) === d);
      if (today.length) {
        poster(today[0], x, y, cell, high - 12, false);
        rect(x + 3, y + 4, 43, 39, ink + "eb", 6);
        if (today.length > 1) {
          rect(x + cell - 64, y + high - 57, 59, 40, accent, 7);
          text(
            "+" + (today.length - 1),
            x + cell - 35,
            y + high - 36,
            25,
            sans,
            foreground(accent),
            "center",
            54,
            800,
          );
        }
      } else rect(x, y, cell, high - 12, ivory + "10", 9);
      text(
        String(d),
        x + 24,
        y + 24,
        25,
        mono,
        today.length ? ivory : muted,
        "center",
      );
    }
  } else if (layout === "Spotlight") {
    const feature = films.reduce((best, f) =>
      f.rating > best.rating ? f : best,
    );
    const rest = films.filter((f) => f !== feature);
    if (!rest.length) grid(films, top, bottom, 1);
    else {
      const heroH = rest.length > 6 ? 340 : rest.length > 3 ? 450 : 630;
      const art = images.get(feature)?.poster;
      c.save();
      c.beginPath();
      c.roundRect(left, top, width, heroH, 16);
      c.clip();
      rect(left, top, width, heroH, tint);
      if (art) {
        cover(art, left, top, width, heroH, images.get(feature));
        rect(left, top, width, heroH, ink + "77");
      }
      const fade = c.createLinearGradient(left, 0, right, 0);
      fade.addColorStop(0, tint + "ff");
      fade.addColorStop(0.67, tint + "d9");
      fade.addColorStop(1, tint + "55");
      c.fillStyle = fade;
      c.fillRect(left, top, width, heroH);
      const posterW = ((heroH - 36) * 2) / 3;
      poster(
        feature,
        right - posterW - 22,
        top + 18,
        posterW,
        heroH - 36,
        false,
      );
      const max = width - posterW - 100;
      const middle = top + heroH / 2;
      text(
        feature.rating && ratings ? "Highest rated" : "In focus",
        left + 40,
        middle - 79,
        30,
        mono,
        accent,
        "left",
        max,
      );
      text(feature.title, left + 38, middle, 79, serif, ivory, "left", max);
      text(
        [
          feature.year,
          ratings && feature.rating ? feature.rating.toFixed(1) + " ★" : "",
        ]
          .filter(Boolean)
          .join("   /   "),
        left + 40,
        middle + 83,
        34,
        sans,
        ivory,
        "left",
        max,
        600,
      );
      c.restore();
      grid(
        rest,
        top + heroH + 24,
        bottom,
        rest.length <= 2 ? rest.length : rest.length === 4 ? 2 : 3,
      );
    }
  } else
    grid(
      films,
      top,
      bottom,
      films.length === 1
        ? 1
        : films.length <= 4
          ? 2
          : films.length <= 9
            ? 3
            : 4,
    );
  rect(left, 1662, width, 2, mix(ink, accent, 0.35));
  text(
    credit ? "@" + credit.replace(/^@/, "") : "Film diary",
    left,
    1719,
    38,
    sans,
    ivory,
    "left",
    650,
    600,
  );
  text(
    total > 1
      ? String(page + 1).padStart(2, "0") +
          " / " +
          String(total).padStart(2, "0")
      : "Filmstrip",
    right,
    1719,
    33,
    mono,
    accent,
    "right",
    240,
  );
  return canvas;
}
