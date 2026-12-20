/**
 * png-decode.ts — decode a PNG into RGBA pixels with Node's built-in zlib (no new dependency). Used by the
 * #858 mark snapping (image-snap.ts) to read a screenshot's pixels. Handles what screenshots and Chrome's
 * own screenshots use: 8-bit gray / gray+alpha / RGB / RGBA / palette, non-interlaced. Anything else
 * (16-bit, interlaced) returns null and the caller re-renders the image to a plain PNG through the
 * rasterizer first (image-pixels.ts). MCP layer (Node API), not engine.
 */
import { inflateSync } from "node:zlib";

export interface RgbaImage { w: number; h: number; data: Uint8ClampedArray }

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** RGBA pixels of a PNG, or null when it is not a PNG this decoder handles. */
export function decodePng(bytes: Uint8Array): RgbaImage | null {
  if (bytes.length < 33 || SIG.some((v, i) => bytes[i] !== v)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  let palette: Uint8Array | undefined;
  let alpha: Uint8Array | undefined;
  const idat: Uint8Array[] = [];
  for (let p = 8; p + 8 <= bytes.length; ) {
    const len = dv.getUint32(p);
    const name = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    const body = bytes.subarray(p + 8, p + 8 + len);
    if (name === "IHDR") {
      w = dv.getUint32(p + 8); h = dv.getUint32(p + 12);
      depth = body[8]; type = body[9]; interlace = body[12];
    } else if (name === "PLTE") palette = body;
    else if (name === "tRNS") alpha = body;
    else if (name === "IDAT") idat.push(body);
    else if (name === "IEND") break;
    p += 12 + len;
  }
  const ch = CHANNELS[type];
  if (!w || !h || depth !== 8 || interlace !== 0 || !ch || (type === 3 && !palette) || w * h > 40_000_000) return null;
  let raw: Uint8Array;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch {
    return null;
  }
  const stride = w * ch;
  if (raw.length < h * (stride + 1)) return null;
  const px = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const out = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? px[out + i - ch] : 0;
      const b = y > 0 ? px[out - stride + i] : 0;
      const c = y > 0 && i >= ch ? px[out - stride + i - ch] : 0;
      const x = raw[src + i];
      px[out + i] = (f === 1 ? x + a : f === 2 ? x + b : f === 3 ? x + ((a + b) >> 1) : f === 4 ? x + paeth(a, b, c) : x) & 255;
    }
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, j = 0; i < w * h; i++, j += ch) {
    let r: number, g: number, b: number, a = 255;
    if (type === 0) { r = g = b = px[j]; }
    else if (type === 4) { r = g = b = px[j]; a = px[j + 1]; }
    else if (type === 2) { r = px[j]; g = px[j + 1]; b = px[j + 2]; }
    else if (type === 6) { r = px[j]; g = px[j + 1]; b = px[j + 2]; a = px[j + 3]; }
    else { const k = px[j]; r = palette![k * 3]; g = palette![k * 3 + 1]; b = palette![k * 3 + 2]; a = alpha && k < alpha.length ? alpha[k] : 255; }
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = a;
  }
  return { w, h, data };
}
