// Image width/height measured at build time, so images added from the dashboard need no manual sizes.
import fs from "node:fs";
import path from "node:path";
import { imageSize } from "image-size";

const PUBLIC = path.resolve(process.cwd(), "public");
const cache = new Map();
export function dims(src) {
  if (!src) return { w: 1080, h: 1350 };
  if (cache.has(src)) return cache.get(src);
  let out = { w: 1080, h: 1350 };
  try {
    const s = imageSize(fs.readFileSync(path.join(PUBLIC, decodeURI(src).replace(/^\//, ""))));
    if (s.width && s.height) out = { w: s.width, h: s.height };
  } catch { /* missing or unreadable file: keep a 4:5 placeholder so the layout never breaks */ }
  cache.set(src, out);
  return out;
}
/** { src } -> { src, w, h } */
export const sized = (src) => ({ src, ...dims(src) });
