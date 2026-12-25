"use client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type RefObject,
} from "react";
import {
  Stage,
  Layer,
  Group,
  Text,
  Image as Picture,
  Rect,
  Star,
  Circle,
  Transformer,
  Line,
} from "react-konva";
import Konva from "konva";
import {
  type Project,
  type Part,
  type Style,
  art,
  letterboxdMark,
  duration,
  sizes,
  fonts,
  usesPoster,
} from "./model";
const sans = "DM Sans Variable";
const fontReady = Promise.all(
  fonts.map((name) =>
    document.fonts.load('40px "' + name + '"').catch(() => {}),
  ),
);
const measure = Konva.Util.createCanvasElement().getContext("2d")!;
const grain = Konva.Util.createCanvasElement();
grain.width = grain.height = 240;
const g = grain.getContext("2d")!,
  pixels = g.createImageData(240, 240);
for (let i = 0; i < pixels.data.length; i += 4) {
  pixels.data[i] =
    pixels.data[i + 1] =
    pixels.data[i + 2] =
      Math.random() * 255;
  pixels.data[i + 3] = 85;
}
g.putImageData(pixels, 0, 0);
function fit(
  str: string,
  font: string,
  max: number,
  width: number,
  spacing = 0,
) {
  measure.font = max + 'px "' + font + '"';
  return Math.max(
    10,
    Math.floor(
      Math.min(
        max,
        (max * (width - spacing * str.length)) /
          Math.max(1, measure.measureText(str).width),
      ),
    ),
  );
}
function layoutTitle(
  title: string,
  font: string,
  width: number,
  scale: number,
) {
  const max = Math.min(168, width * 0.19);
  const text = title.replace(/[\r\n]+/g, " ").trim();
  const spacing =
    font === fonts[0]
      ? Math.min(3, (width * 0.12) / Math.max(1, text.length))
      : 0;
  // Konva draws tracked text one glyph at a time, without kerning.
  measure.save();
  measure.fontKerning = spacing ? "none" : "auto";
  const lineWidth = (line: string) =>
    measure.measureText(line).width + spacing * line.length;
  measure.font = max + 'px "' + font + '"';
  const full = lineWidth(text);
  let lines = [text];
  // Balance very long names at a word boundary within the original height budget.
  if (full > width * 2.25 && text.includes(" ")) {
    let split = 0,
      distance = Infinity,
      advance = 0;
    for (const word of text.split(" ")) {
      advance += lineWidth(word);
      const delta = Math.abs(advance - full / 2);
      if (delta < distance && split + word.length < text.length) {
        distance = delta;
        split += word.length;
      } else break;
      advance += lineWidth(" ");
      split++;
    }
    if (split > 0 && split < text.length)
      lines = [text.slice(0, split).trimEnd(), text.slice(split).trimStart()];
  }
  // Measure at the actual rendering size. Variable fonts need not scale linearly.
  let low = 0,
    high = max / lines.length;
  const widest = (size: number) => {
    measure.font = size + 'px "' + font + '"';
    return Math.max(...lines.map(lineWidth));
  };
  if (widest(high) <= width - 2) low = high;
  else {
    for (let i = 0; i < 12; i++) {
      const size = (low + high) / 2;
      if (widest(size) <= width - 2) low = size;
      else high = size;
    }
  }
  const size = low * Math.min(1, scale);
  const measured = widest(size);
  measure.restore();
  return {
    text: lines.join("\n"),
    size,
    spacing,
    width: measured,
    height: size * lines.length * 1.08,
  };
}
function wrap(
  str: string,
  width: number,
  size: number,
  limit: number,
  font = sans,
) {
  measure.font = size + 'px "' + font + '"';
  const lines: string[] = [];
  paragraphs: for (const p of str.split("\n")) {
    if (lines.length > limit) break;
    let line = "";
    for (const ch of Array.from(p)) {
      if (measure.measureText(line + ch).width > width) {
        let split = line.lastIndexOf(" ");
        if (split < line.length * 0.5) split = line.length;
        lines.push(line.slice(0, split));
        if (lines.length > limit) break paragraphs;
        line = line.slice(split).trimStart();
      }
      line += ch;
    }
    lines.push(line);
  }
  const cut = lines.length > limit;
  return {
    text: lines
      .slice(0, limit)
      .join("\n")
      .replace(/..$/, (v) => (cut ? "…" : v)),
    cut,
    n: Math.min(limit, lines.length),
  };
}
function Stars({
  x,
  y,
  rating,
  size,
  fill,
}: {
  x: number;
  y: number;
  rating: number;
  size: number;
  fill: string;
}) {
  return (
    <Group x={x} y={y}>
      {Array.from({ length: 5 }, (_, i) => (
        <Group x={i * size * 1.12} key={i}>
          <Star
            numPoints={5}
            innerRadius={size * 0.23}
            outerRadius={size * 0.5}
            fill={fill}
            opacity={0.22}
          />
          <Group
            clipX={-size / 2}
            clipY={-size / 2}
            clipWidth={size * Math.max(0, Math.min(1, rating - i))}
            clipHeight={size}
          >
            <Star
              numPoints={5}
              innerRadius={size * 0.23}
              outerRadius={size * 0.5}
              fill={fill}
            />
          </Group>
        </Group>
      ))}
    </Group>
  );
}
type Props = {
  active?: Part;
  select?: (id: Part) => void;
  project: Project;
  stageRef: RefObject<Konva.Stage | null>;
  change: (v: Partial<Style>) => void;
  onState: (v: string) => void;
};
export default function Poster({
  project: p,
  stageRef,
  active,
  select,
  change,
  onState,
}: Props) {
  const s = p.style,
    m = p.films[0],
    show = s.show;
  const [w, h] = sizes[s.size];
  const wide = w > h,
    archive = s.template === "Archive",
    ticket = s.template === "Ticket",
    split = s.template === "Split" || archive || ticket,
    editor = s.template === "Editorial" || s.template === "Noir",
    center = !editor && !split;
  const withPoster = usesPoster(s.template);
  const bg = p.grid ? p.gridBackground || "" : m.still || m.poster,
    logo = show.title ? m.logo : "";
  const [loaded, setLoaded] = useState<{
    sources: string[];
    imgs: Record<string, HTMLImageElement>;
  }>({ sources: [], imgs: {} });
  // Compare only image strings. Text and position edits also replace the
  // films array and must not serialize multi-megabyte uploaded data URLs.
  const [first, second, third, fourth] = p.grid
    ? p.films.map((f) => f.poster || f.still)
    : [m.poster, logo];
  const sources = useMemo(
    () =>
      Array.from(
        new Set([
          show.credit ? letterboxdMark : "",
          bg,
          first,
          second,
          third,
          fourth,
        ]),
      ).filter(Boolean),
    [bg, show.credit, first, second, third, fourth],
  );
  useEffect(() => {
    let alive = true;
    if (loaded.sources === sources) return;
    const imgs: Record<string, HTMLImageElement> = {};
    Promise.all([
      fontReady,
      ...sources.map(async (url) => {
        if (loaded.imgs[url]) {
          imgs[url] = loaded.imgs[url];
          return;
        }
        const img = Konva.Util.createImageElement();
        img.src = art(url);
        try {
          await img.decode();
          imgs[url] = img;
        } catch {}
      }),
    ]).then(() => {
      if (alive) setLoaded({ sources, imgs });
    });
    return () => {
      alive = false;
    };
  }, [sources, loaded]);
  const loadedOk = loaded.sources === sources,
    images = loaded.imgs;
  const bgImg = images[bg] || (!p.grid ? images[m.poster] : undefined),
    titleImg = logo ? images[logo] : undefined;
  const back = useMemo(() => {
    if (!bgImg || (!s.blur && (p.grid || s.template !== "Noir"))) return bgImg;
    const c = Konva.Util.createCanvasElement();
    c.width = bgImg.width;
    c.height = bgImg.height;
    const ctx = c.getContext("2d")!;
    ctx.filter =
      (!p.grid && s.template === "Noir" ? "grayscale(1) contrast(1.2) " : "") +
      "blur(" +
      s.blur +
      "px)";
    ctx.drawImage(
      bgImg,
      -s.blur,
      -s.blur,
      c.width + 2 * s.blur,
      c.height + 2 * s.blur,
    );
    return c;
  }, [bgImg, s.blur, s.template, p.grid]);
  const factor = back ? Math.max(w / back.width, h / back.height) * s.zoom : 1;
  const bw = (back?.width || w) * factor,
    bh = (back?.height || h) * factor;
  const parts = s.parts || {};
  const face = (id: Part, def = sans) => parts[id]?.font || def;
  const titleFace = face("title", s.font);
  const hero = !p.grid && m.still === "/film/b0.jpg" && s.template === "Cinema";
  const bx = (w - bw) / 2 + s.x,
    by = (h - bh) / 2 - (hero ? h * 0.136 : 0) + s.y;
  const smart = useMemo(() => {
    if (!back || !s.auto) return { top: false, shade: 0 };
    const sample = Konva.Util.createCanvasElement();
    sample.width = sample.height = 32;
    const c = sample.getContext("2d")!;
    c.drawImage(
      back,
      (bx * 32) / w,
      (by * 32) / h,
      (bw * 32) / w,
      (bh * 32) / h,
    );
    function detail(y: number) {
      const data = c.getImageData(2, y, 28, 9).data;
      let sum = 0,
        lum = 0;
      for (let i = 4; i < data.length; i += 4) {
        lum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        sum +=
          Math.abs(data[i] - data[i - 4]) +
          Math.abs(data[i + 1] - data[i - 3]) +
          Math.abs(data[i + 2] - data[i - 2]);
      }
      return { detail: sum, light: lum / (data.length / 4 - 1) };
    }
    const upper = detail(5),
      lower = detail(19);
    const top = !withPoster && !p.grid && upper.detail < lower.detail;
    const brightness =
      withPoster || p.grid
        ? Math.max(upper.light, lower.light)
        : top
          ? upper.light
          : lower.light;
    return {
      top,
      shade: Math.min(0.55, Math.max(0, 1 - 100 / Math.max(1, brightness))),
    };
  }, [back, s.auto, withPoster, p.grid, bx, by, w, h, bw, bh]);
  const title = show.title ? m.title : "";
  const meta = [
    show.year && m.year,
    show.director && m.director,
    show.runtime && duration(m.runtime),
  ]
    .filter(Boolean)
    .join("   •   ");
  const lower = [
    show.date && m.date,
    show.badges && m.liked && "♥ Liked",
    show.badges && m.rewatch && "↻ Rewatch",
  ]
    .filter(Boolean)
    .join("     ");
  const tw = split ? w * 0.49 : w * 0.87,
    align = center ? "center" : "left";
  const titleLayout = useMemo(
    () => layoutTitle(title, titleFace, tw, s.scale),
    [title, titleFace, tw, s.scale, loadedOk],
  );
  const titleH = titleImg
    ? Math.min(178, (tw * titleImg.height) / titleImg.width)
    : title
      ? titleLayout.height
      : 0;
  const rating = show.rating && !!m.rating,
    reviewSize = 34 * s.reviewSize;
  const reviewFace = face("review");
  const review = useMemo(
    () =>
      show.review && m.review
        ? wrap(
            m.review,
            tw * 0.96,
            reviewSize,
            Math.max(
              1,
              Math.floor((h * (split ? 0.31 : 0.145)) / (reviewSize * 1.3)),
            ),
            reviewFace,
          )
        : null,
    [show.review, m.review, tw, reviewSize, h, split, reviewFace, loadedOk],
  );
  const blockH =
    titleH +
    (meta ? 62 : 0) +
    (rating ? 79 : 0) +
    (lower ? 44 : 0) +
    (review ? review.n * reviewSize * 1.3 + 26 : 0);
  const mainY = split
    ? (h - blockH) / 2
    : (s.auto ? smart.top : editor || s.template === "Marquee")
      ? h * (s.size === "Story" ? 0.23 : 0.18)
      : h - blockH - (s.size === "Story" ? 440 : h * 0.121);
  const ph =
      Math.max(
        90,
        Math.min(
          split ? h * 0.66 : mainY - h * 0.18,
          w * (split ? 0.51 : 0.72),
        ),
      ) * s.posterScale,
    pw = (ph * 2) / 3;
  const posterX = (archive ? w * 0.76 : split ? w * 0.241 : w * 0.5) - pw / 2,
    posterY = split
      ? h * 0.5 - ph / 2
      : (mainY + h * (s.size === "Story" ? 0.15 : 0.05) - ph) / 2;
  const footer = p.grid ? p.credit : m.user;
  const mark = images[letterboxdMark];
  const markWidth = mark ? (28 * mark.width) / mark.height : 0;
  const note = !loadedOk
    ? "Loading artwork…"
    : sources.some(
          (u) =>
            !images[u] && (p.grid || u !== m.poster || withPoster || !bgImg),
        )
      ? "Image unavailable. Choose another image."
      : !p.grid && review?.cut
        ? "Review shortened to fit."
        : "";
  useEffect(() => {
    onState(note);
  }, [note, onState]);
  const draggable = (
    x: number,
    y: number,
    kx: "x" | "px" | "tx",
    ky: "y" | "py" | "ty",
  ) => ({
    x: x + s[kx],
    y: y + s[ky],
    draggable: true,
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) =>
      change({
        [kx]: Math.round(e.target.x() - x),
        [ky]: Math.round(e.target.y() - y),
      }),
  });
  const text = {
    fontFamily: sans,
    fill: s.auto ? "#ffffff" : s.color,
    ...(s.auto
      ? {
          shadowColor: "black",
          shadowBlur: 9,
          shadowOpacity: 1,
          shadowOffsetY: 2,
          stroke: "#000a",
          strokeWidth: 2,
          fillAfterStrokeEnabled: true,
        }
      : {}),
  };
  function type(id: Part, def = sans) {
    return {
      ...text,
      fontFamily: face(id, def),
      fill: parts[id]?.color || text.fill,
    };
  }
  const handles = useRef<Konva.Transformer>(null);
  const [guides, guide] = useState<(number | undefined)[]>([]);
  useLayoutEffect(() => {
    const tr = handles.current;
    if (!tr || !active) return;
    const node = stageRef.current?.findOne("#" + active);
    tr.nodes(node && node.isVisible() && !parts[active]?.locked ? [node] : []);
    tr.forceUpdate();
  }, [active, p, loaded, stageRef]);
  function layer(id: Part, x = 0, y = 0) {
    const settings = parts[id] || {};
    const scale = settings.scale || 1;
    const activate = () => select?.(id);
    function save(e: Konva.KonvaEventObject<Event>) {
      const n = e.currentTarget;
      guide([]);
      change({
        parts: {
          ...parts,
          [id]: {
            ...settings,
            x: Math.round(n.x() - x),
            y: Math.round(n.y() - y),
            scale: Math.round(n.scaleX() * 100) / 100,
          },
        },
      });
    }
    return {
      id,
      x: x + (settings.x || 0),
      y: y + (settings.y || 0),
      scaleX: scale,
      scaleY: scale,
      visible: !settings.hidden,
      draggable: !settings.locked,
      listening: !settings.locked,
      onClick: activate,
      onTap: activate,
      onDragStart: activate,
      onDragEnd: save,
      onTransformEnd: save,
      onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => {
        if (s.snap === false) return;
        const n = e.currentTarget;
        const r = n.getClientRect({ skipShadow: true });
        const snap = (
          start: number,
          length: number,
          total: number,
          move: (d: number) => void,
        ) => {
          for (const target of [
            total / 2,
            total * 0.05,
            total * 0.95,
            0,
            total,
          ]) {
            for (const point of [start + length / 2, start, start + length]) {
              if (Math.abs(point - target) < 12) {
                move(target - point);
                return target;
              }
            }
          }
        };
        guide([
          snap(r.x, r.width, w, (d) => n.x(n.x() + d)),
          snap(r.y, r.height, h, (d) => n.y(n.y() + d)),
        ]);
      },
    };
  }
  const header = p.grid ? p.subheading : show.header ? s.label : "";
  const headerY = (!p.grid && s.size === "Story" ? 0.155 : 0.082) * h;
  let top = titleH;
  const metaY = top;
  if (meta) top += 62;
  const starsY = top + 28;
  if (rating) top += 79;
  const lowerY = top;
  if (lower) top += 44;
  const columns = wide ? 4 : 2,
    rows = 4 / columns;
  const gridH = (h * (s.size === "Story" ? 0.585 : 0.71)) / rows,
    gridW = (w * 0.9) / columns,
    gh = Math.min(gridH - 91, gridW * 1.27),
    gw = (gh * 2) / 3;
  return (
    <Stage ref={stageRef} width={w} height={h}>
      <Layer>
        <Rect width={w} height={h} fill={s.base} />
        {back && (
          <Picture
            image={back}
            width={bw}
            height={bh}
            {...draggable(
              (w - bw) / 2,
              (h - bh) / 2 - (hero ? h * 0.136 : 0),
              "x",
              "y",
            )}
          />
        )}
        <Group listening={false}>
          <Rect
            width={w}
            height={h}
            fillRadialGradientStartPoint={{ x: w / 2, y: h / 2 }}
            fillRadialGradientEndPoint={{ x: w / 2, y: h / 2 }}
            fillRadialGradientStartRadius={w * 0.18}
            fillRadialGradientEndRadius={Math.hypot(w, h) * 0.5}
            fillRadialGradientColorStops={[
              0,
              "transparent",
              1,
              "rgba(0,0,0," + s.vignette / 100 + ")",
            ]}
          />
          {(!p.grid || back) && (
            <Rect
              width={w}
              height={h}
              fillLinearGradientStartPoint={{ x: 0, y: 0 }}
              fillLinearGradientEndPoint={{ x: 0, y: h }}
              fillLinearGradientColorStops={[
                0,
                "rgba(0,0,0,.31)",
                0.26,
                "rgba(0,0,0,0)",
                0.45,
                "rgba(0,0,0,0)",
                0.74,
                "rgba(0,0,0,.59)",
                0.86,
                hero ? "rgba(9,6,5,1)" : "rgba(0,0,0,.78)",
                1,
                hero ? "rgba(9,6,5,1)" : "rgba(0,0,0,.94)",
              ]}
            />
          )}
          {(!p.grid || back) && (
            <Rect
              width={w}
              height={h}
              fill={s.base}
              opacity={Math.min(
                0.98,
                s.dark / 120 + (editor || withPoster ? 0.32 : 0),
              )}
            />
          )}
          {smart.shade > 0 && (
            <Rect width={w} height={h} fill="black" opacity={smart.shade} />
          )}
          <Rect
            width={w}
            height={h}
            fillPatternImage={grain as unknown as HTMLImageElement}
            opacity={s.grain / 100}
          />
          {!p.grid && (
            <>
              {s.template === "Festival" && (
                <>
                  <Rect
                    x={32}
                    y={32}
                    width={w - 64}
                    height={h - 64}
                    stroke={s.accent}
                    strokeWidth={4}
                  />
                  {[0, 1].map((i) => (
                    <Rect
                      key={i}
                      x={w * 0.38}
                      y={i ? h - 39 : 25}
                      width={w * 0.24}
                      height={14}
                      fill={s.accent}
                    />
                  ))}
                </>
              )}
              {s.template === "Marquee" &&
                [0, 1].map((i) => (
                  <Rect
                    key={i}
                    x={w * 0.2}
                    y={mainY + (i ? blockH + 22 : -30)}
                    width={w * 0.6}
                    height={5}
                    fill={s.accent}
                  />
                ))}
              {s.template === "Noir" && (
                <Rect
                  x={w * 0.037}
                  y={mainY}
                  width={10}
                  height={blockH}
                  fill={s.accent}
                />
              )}
              {s.template === "Sunset" && (
                <>
                  <Rect
                    width={w}
                    height={h}
                    fillLinearGradientStartPoint={{ x: 0, y: 0 }}
                    fillLinearGradientEndPoint={{ x: 0, y: h }}
                    fillLinearGradientColorStops={[
                      0,
                      "#4c10747a",
                      0.56,
                      "#ff62334d",
                      1,
                      "#220e37e8",
                    ]}
                  />
                  <Circle
                    x={w / 2}
                    y={h * 0.34}
                    radius={Math.min(w, h) * 0.19}
                    fill={s.accent}
                    opacity={0.22}
                  />
                </>
              )}
              {s.template === "Panorama" &&
                [0, h - 54].map((y) => (
                  <Group y={y} key={y}>
                    <Rect width={w} height={54} fill="black" />
                    {Array.from({ length: 20 }, (_, i) => (
                      <Rect
                        key={i}
                        x={((i + 0.24) * w) / 20}
                        y={17}
                        width={w * 0.026}
                        height={20}
                        fill="#fff9"
                        cornerRadius={4}
                      />
                    ))}
                  </Group>
                ))}
              {ticket && (
                <>
                  <Rect
                    x={w * 0.034}
                    y={h * 0.1}
                    width={w * 0.932}
                    height={h * 0.8}
                    fill="#09080cbd"
                    cornerRadius={34}
                    stroke={s.accent}
                    strokeWidth={3}
                  />
                  <Line
                    points={[w * 0.433, h * 0.1, w * 0.433, h * 0.9]}
                    stroke={s.accent}
                    strokeWidth={3}
                    dash={[10, 14]}
                  />
                </>
              )}
              {archive && <Rect width={w * 0.59} height={h} fill="#0a090de0" />}
            </>
          )}
        </Group>
        {header && (
          <Group {...layer("header", 0, headerY - 16)}>
            <Text
              {...type("header")}
              width={w}
              text={header.toUpperCase()}
              align="center"
              fontStyle="bold"
              letterSpacing={8}
              fontSize={fit(header, face("header"), 28, w * 0.88, 8)}
            />
          </Group>
        )}
        {p.grid ? (
          <>
            <Group {...layer("heading", 0, headerY + 30)}>
              <Text
                {...type("heading", s.font)}
                text={p.heading}
                width={w}
                align="center"
                fontSize={fit(
                  p.heading,
                  face("heading", s.font),
                  Math.min(98, h * 0.08),
                  w * 0.86,
                )}
              />
            </Group>
            <Group {...layer("grid")}>
              {p.films.map((f, i) => {
                const img = images[f.poster || f.still];
                return (
                  <Group
                    key={i}
                    x={w * 0.05 + gridW * ((i % columns) + 0.5)}
                    y={h * 0.21 + Math.floor(i / columns) * gridH}
                  >
                    <Rect
                      x={-gw / 2}
                      width={gw}
                      height={gh}
                      fill="#ffffff14"
                      cornerRadius={9}
                    />
                    {img ? (
                      <Picture
                        image={img}
                        x={-gw / 2}
                        width={gw}
                        height={gh}
                        cornerRadius={9}
                      />
                    ) : (
                      <Text
                        {...type("grid")}
                        text={String(i + 1)}
                        opacity={0.5}
                        fontSize={46}
                        x={-16}
                        y={gh / 2}
                      />
                    )}
                    <Text
                      {...type("grid")}
                      x={-gridW * 0.47}
                      y={gh + 10}
                      width={gridW * 0.94}
                      align="center"
                      fontSize={fit(f.title, face("grid"), 27, gridW * 0.92)}
                      text={f.title}
                    />
                    {f.views && (
                      <Text
                        {...type("grid")}
                        x={gw / 2 - 68}
                        y={8}
                        text={f.views + "×"}
                        fontSize={31}
                        stroke="#000"
                        strokeWidth={3}
                        fillAfterStrokeEnabled
                      />
                    )}
                    {show.rating && f.rating > 0 && (
                      <Stars
                        x={-55}
                        y={gh + 58}
                        rating={f.rating}
                        size={25}
                        fill={s.accent}
                      />
                    )}
                  </Group>
                );
              })}
            </Group>
          </>
        ) : (
          <>
            {withPoster && images[m.poster] && (
              <Group {...layer("poster", posterX + s.px, posterY + s.py)}>
                {s.template === "Polaroid" && (
                  <Rect
                    x={-16}
                    y={-16}
                    width={pw + 32}
                    height={ph + 64}
                    fill="#fff9ed"
                  />
                )}
                <Picture
                  image={images[m.poster]}
                  width={pw}
                  height={ph}
                  cornerRadius={s.template === "Polaroid" ? 0 : 13}
                  shadowBlur={40}
                  shadowOpacity={0.5}
                />
              </Group>
            )}
            <Group
              x={(archive ? w * 0.065 : split ? w * 0.46 : (w - tw) / 2) + s.tx}
              y={mainY + s.ty}
            >
              {titleImg ? (
                <Group
                  {...layer(
                    "logo",
                    center
                      ? (tw - (titleH * titleImg.width) / titleImg.height) / 2
                      : 0,
                  )}
                >
                  <Picture
                    image={titleImg}
                    height={titleH}
                    width={(titleH * titleImg.width) / titleImg.height}
                  />
                </Group>
              ) : (
                title && (
                  <Group {...layer("title")}>
                    <Text
                      {...type("title", s.font)}
                      text={titleLayout.text}
                      align={align}
                      x={center ? (tw - titleLayout.width) / 2 : 0}
                      fontSize={titleLayout.size}
                      letterSpacing={titleLayout.spacing}
                    />
                  </Group>
                )
              )}
              {meta && (
                <Group {...layer("meta", 0, metaY)}>
                  <Text
                    {...type("meta")}
                    text={meta}
                    fontSize={fit(meta, face("meta"), 36, tw)}
                    width={tw}
                    align={align}
                  />
                </Group>
              )}
              {rating && (
                <Group {...layer("rating", 0, starsY)}>
                  <Stars
                    x={center ? tw / 2 - 2.24 * 54 : 27}
                    y={0}
                    rating={m.rating}
                    size={54}
                    fill={parts.rating?.color || s.accent}
                  />
                </Group>
              )}
              {lower && (
                <Group {...layer("badges", 0, lowerY)}>
                  <Text
                    {...type("badges")}
                    text={lower}
                    fontSize={27}
                    width={tw}
                    align={align}
                  />
                </Group>
              )}
              {review && (
                <Group {...layer("review", 0, top + 16)}>
                  <Text
                    {...type("review")}
                    text={review.text}
                    fontSize={reviewSize}
                    lineHeight={1.3}
                    width={tw}
                    align={align}
                  />
                </Group>
              )}
            </Group>
          </>
        )}
        {show.credit && (
          <Group
            {...layer(
              "credit",
              w / 2,
              h *
                (s.size === "Story"
                  ? 0.811
                  : !p.grid && s.template === "Panorama"
                    ? 0.9
                    : 0.946),
            )}
          >
            {mark && (
              <Picture
                image={mark}
                x={-markWidth / 2}
                y={-14}
                width={markWidth}
                height={28}
              />
            )}
            {footer && (
              <Text
                {...type("credit")}
                text={"@" + footer.replace(/^@/, "")}
                x={-w / 2}
                y={19}
                width={w}
                align="center"
                fontSize={27}
              />
            )}
          </Group>
        )}
      </Layer>
      {(active || guides.length > 0) && (
        <Layer>
          {guides.map(
            (n, i) =>
              n !== undefined && (
                <Line
                  key={i}
                  listening={false}
                  stroke="#ffc857"
                  strokeWidth={3}
                  points={i ? [0, n, w, n] : [n, 0, n, h]}
                />
              ),
          )}
          {active && (
            <Transformer
              ref={handles}
              rotateEnabled={false}
              flipEnabled={false}
              enabledAnchors={[
                "top-left",
                "top-right",
                "bottom-left",
                "bottom-right",
              ]}
              borderStroke="#ffc857"
              borderStrokeWidth={3}
              anchorSize={24}
              anchorStroke="#ffc857"
              anchorCornerRadius={6}
              boundBoxFunc={(old, next) =>
                next.width < 30 ||
                next.height < 20 ||
                next.width > w * 4 ||
                next.height > h * 4
                  ? old
                  : next
              }
            />
          )}
        </Layer>
      )}
    </Stage>
  );
}
