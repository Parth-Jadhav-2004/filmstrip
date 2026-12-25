import type Konva from "konva";
import { Util } from "konva/lib/Util";
export function resolution(w: number, h: number, edge: string) {
  const ratio = Number(edge) / Math.max(w, h) || 1;
  return { ratio, width: Math.floor(w * ratio), height: Math.floor(h * ratio) };
}
export function still(layer: Konva.Layer, format: string, edge: string) {
  const { ratio } = resolution(layer.width(), layer.height(), edge);
  return layer.toBlob({
    pixelRatio: ratio,
    mimeType: "image/" + format,
    quality: 0.95,
  });
}
export async function motion(layer: Konva.Layer, effect: string) {
  const canvas = Util.createCanvasElement();
  const base = layer.toCanvas({ pixelRatio: 1 });
  const w = (canvas.width = base.width),
    h = (canvas.height = base.height);
  const ctx = canvas.getContext("2d")!;
  const stream = canvas.captureStream(30);
  try {
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/webm",
      videoBitsPerSecond: 8000000,
    });
    const chunks: Blob[] = [];
    const done = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => reject(Error());
      recorder.onstop = () =>
        chunks.length
          ? resolve(new Blob(chunks, { type: "video/webm" }))
          : reject(Error());
    });
    const start = performance.now();
    let frame = 0;
    function draw() {
      const t = Math.min(1, (performance.now() - start) / 4000);
      ctx.drawImage(base, 0, 0);
      if (effect === "Light sweep") {
        const x = (t * 2 - 0.5) * w;
        const light = ctx.createLinearGradient(
          x - w * 0.35,
          0,
          x + w * 0.35,
          h * 0.25,
        );
        light.addColorStop(0, "#fff0");
        light.addColorStop(0.5, "#ffe9cf52");
        light.addColorStop(1, "#fff0");
        ctx.fillStyle = light;
        ctx.fillRect(0, 0, w, h);
      } else {
        for (let i = 0; i < 95; i++) {
          const a = Math.PI * 2 * (t + i * 0.043);
          ctx.fillStyle =
            "rgba(255,239,210," + (0.4 + Math.cos(a * 2) * 0.34) + ")";
          ctx.beginPath();
          ctx.arc(
            w * ((i * 0.618) % 1) + Math.sin(a) * 23,
            h * ((i * 0.733) % 1) + Math.cos(a) * 65,
            1 + (i % 5),
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
      if (t < 1) frame = requestAnimationFrame(draw);
      else if (recorder.state === "recording") recorder.stop();
    }
    recorder.start();
    draw();
    try {
      return await done;
    } finally {
      cancelAnimationFrame(frame);
    }
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
