// Regenerate display variants after replacing any of the full-size demo files.
// Use the carousel's 2:3 frame and CSS object positions at two pixel densities.
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
await mkdir("public/previews", { recursive: true });
for (const id of ["b0", "b2", "b3", "b5", "p3", "p4"]) {
  const source = "public/film/" + id + ".jpg";
  await sharp(source)
    .resize({ height: 260, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile("public/previews/" + id + ".webp");
  if (!["b0", "b2", "p3"].includes(id)) continue;
  const { width, height } = await sharp(source).metadata();
  const w = Math.min(width, Math.round((height * 2) / 3));
  const h = Math.min(height, Math.round((width * 3) / 2));
  for (const size of [320, 640]) {
    await sharp(source)
      .extract({
        width: w,
        height: h,
        left: Math.round((width - w) * (id === "b2" ? 0.62 : 0.5)),
        top: Math.round((height - h) * (id === "b0" ? 0.6 : 0.5)),
      })
      .resize(size)
      .webp({ quality: 83 })
      .toFile("public/previews/" + id + "-" + size + ".webp");
  }
}
