export type Film = {
  title: string;
  year: string;
  director: string;
  runtime: string;
  id: string;
  type: "movie" | "tv";
  posters: string[];
  stills: string[];
  logos: string[];
  poster: string;
  still: string;
  logo: string;
  rating: number;
  date: string;
  liked: boolean;
  rewatch: boolean;
  review: string;
  user: string;
  languages?: Record<string, string>;
  needsDetails?: boolean;
  galleryLoaded?: boolean;
  views?: number;
  link?: string;
};
export const blank: Film = {
  title: "",
  year: "",
  director: "",
  runtime: "",
  id: "",
  type: "movie",
  posters: [],
  stills: [],
  logos: [],
  poster: "",
  still: "",
  logo: "",
  rating: 0,
  date: "",
  liked: false,
  rewatch: false,
  review: "",
  user: "",
};
export const demo: Film = {
  ...blank,
  title: "Blade Runner 2049",
  year: "2017",
  director: "Denis Villeneuve",
  runtime: "164",
  id: "tt1856101",
  rating: 4.5,
  posters: Array.from({ length: 6 }, (_, i) => "/film/p" + i + ".jpg"),
  stills: Array.from({ length: 9 }, (_, i) => "/film/b" + i + ".jpg"),
  poster: "/film/p0.jpg",
  still: "/film/b0.jpg",
};
export const sizes = {
  Portrait: [1080, 1350, "4:5"],
  Story: [1080, 1920, "9:16"],
  Square: [1080, 1080, "1:1"],
  Wide: [1920, 1080, "16:9"],
} as const;
export const templates = [
  "Cinema",
  "Classic",
  "Editorial",
  "Split",
  "Marquee",
  "Noir",
  "Polaroid",
  "Festival",
  "Panorama",
  "Ticket",
  "Archive",
  "Sunset",
] as const;
export const fonts = [
  "Bebas Neue",
  "DM Serif Display",
  "DM Sans Variable",
  "Space Mono",
  "Oswald Variable",
];
export const visibility = {
  header: true,
  title: true,
  year: true,
  director: true,
  runtime: true,
  rating: true,
  date: true,
  review: true,
  badges: true,
  credit: true,
};
export type Part =
  | "header"
  | "poster"
  | "title"
  | "logo"
  | "meta"
  | "rating"
  | "badges"
  | "review"
  | "credit"
  | "heading"
  | "grid";
export type Placement = {
  x?: number;
  y?: number;
  scale?: number;
  font?: string;
  color?: string;
  hidden?: boolean;
  locked?: boolean;
};
export type Style = {
  parts?: Partial<Record<Part, Placement>>;
  snap?: boolean;
  auto?: boolean;
  size: keyof typeof sizes;
  template: (typeof templates)[number];
  font: string;
  accent: string;
  color: string;
  base: string;
  dark: number;
  grain: number;
  blur: number;
  vignette: number;
  zoom: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  px: number;
  py: number;
  posterScale: number;
  scale: number;
  reviewSize: number;
  label: string;
  show: typeof visibility;
};
export const positions = {
  parts: undefined,
  x: 0,
  y: 0,
  zoom: 1,
  tx: 0,
  ty: 0,
  px: 0,
  py: 0,
  posterScale: 1,
};
// Only the appearance controls belong in a preset, including when reading older full-style saves.
export function stylePreset(style: Style) {
  const { font, accent, color, base, dark, grain, blur, vignette, reviewSize } =
    style;
  return { font, accent, color, base, dark, grain, blur, vignette, reviewSize };
}
export const initialStyle: Style = {
  size: "Portrait",
  template: "Cinema",
  font: fonts[0],
  accent: "#ffaf54",
  color: "#fff7e9",
  base: "#130f0e",
  dark: 24,
  grain: 18,
  blur: 0,
  vignette: 22,
  ...positions,
  scale: 1,
  reviewSize: 1,
  label: "",
  show: visibility,
};
export type Project = {
  films: Film[];
  style: Style;
  grid: boolean;
  heading: string;
  subheading: string;
  gridBackground?: string;
  credit: string;
};
export const start: Project = {
  films: [demo, blank, blank, blank],
  style: initialStyle,
  grid: false,
  heading: "Recent watches",
  subheading: "Film diary",
  credit: "",
};
export const letterboxdMark = "/letterboxd-dots.svg";
export const art = (u: string) =>
  u && u.startsWith("https://") ? "/api/image?src=" + encodeURIComponent(u) : u;
// Only reduce the display URL for small tiles. The project stores the
// original reference for editing, artwork selection and full-size exports.
export function thumbnail(url: string) {
  if (!url?.startsWith("https://image.tmdb.org/t/p/")) return art(url);
  return art(url.replace("/w780/", "/w185/").replace("/w1280/", "/w300/"));
}
export function duration(v: string) {
  const n = Number(v);
  return !n
    ? ""
    : [
        Math.floor(n / 60) ? Math.floor(n / 60) + "h" : "",
        n % 60 ? (n % 60) + "m" : "",
      ]
        .filter(Boolean)
        .join(" ");
}

// Leave custom captions intact when upgrading previously saved drafts.
export function restoreStyle(style: Style, version = 1): Style {
  return version === 1 && style.label === "Just watched"
    ? { ...style, label: "" }
    : style;
}

export function usesPoster(template: Style["template"]) {
  return ["Classic", "Split", "Polaroid", "Ticket", "Archive"].includes(
    template,
  );
}
