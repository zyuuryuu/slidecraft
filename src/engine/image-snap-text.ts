/**
 * image-snap-text.ts — pixel basics and the TEXT / ICON side of image-snap (#858, split for R1): what
 * counts as "content" against a background color, and the box of the text line / icon a point means
 * (letters and word gaps joined, never two lines). Pure (R2).
 */

export interface Pixels { w: number; h: number; data: Uint8ClampedArray } // RGBA, row-major
export interface PxBox { x: number; y: number; w: number; h: number }
export type Rgb = [number, number, number];

/** Max per-channel difference that counts as "the same color" by default. */
export const COLOR_TOL = 24;
const CONTENT_TOL = 12; // a pixel farther than this from the background color is content (text, icon)
const MAX_CLUSTER_LINES = 4; // a "content" cluster taller than this many glyph heights is not one item
const NEAR_RADIUS = 12; // px: a point this close to text / an icon still means it
const MAX_LINE_H = 64; // px: the tallest single text line (a 2× HiDPI heading)
const LINE_JOIN = 0.55; // × the found line's height: the widest gap inside one text item (letters, a word space)

/** The pixel's color composited over white (transparent screenshot areas read as white). */
export function rgb(p: Pixels, i: number): Rgb {
  const a = p.data[i * 4 + 3] / 255;
  const c = (k: number) => Math.round(p.data[i * 4 + k] * a + 255 * (1 - a));
  return [c(0), c(1), c(2)];
}
export const diff = (a: Rgb, b: Rgb) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
export const near = (a: Rgb, b: Rgb, tol = COLOR_TOL) => diff(a, b) <= tol;

/** Content pixels (not the background color) around the point, joined across letter / word gaps on the
 *  same line: the box of the cluster the point belongs to (or is nearest to, within the join distance). */
export function contentCluster(p: Pixels, px: number, py: number, bg: Rgb, glyphH = 14, radius = NEAR_RADIUS): PxBox | undefined {
  const c = clusterJoined(p, px, py, bg, glyphH, radius, Math.max(3, Math.min(6, Math.round(glyphH * 0.45))));
  // Larger text (a heading, a 2× HiDPI screenshot, wide-set kana) has wider gaps than body text: once the
  // line's height is known, join again with gaps scaled to it — kept only if it stays on that one line.
  if (!c || c.h > MAX_LINE_H) return c; // taller than a text line (a picture, an icon block): no word gaps
  const joinX = Math.round(c.h * LINE_JOIN);
  if (joinX <= Math.max(3, Math.min(6, Math.round(glyphH * 0.45)))) return c;
  const wide = clusterJoined(p, px, py, bg, glyphH, radius, joinX);
  return wide && wide.h <= c.h * 1.3 ? wide : c;
}

function clusterJoined(p: Pixels, px: number, py: number, bg: Rgb, glyphH: number, radius: number, joinX: number): PxBox | undefined {
  const joinY = 2; // joins the parts of one CJK glyph (日 over 取 in 最), never two text lines
  const win = { x0: Math.max(0, px - 400), x1: Math.min(p.w - 1, px + 400), y0: Math.max(0, py - 150), y1: Math.min(p.h - 1, py + 150) };
  const W = win.x1 - win.x0 + 1;
  const H = win.y1 - win.y0 + 1;
  const content = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) content[y * W + x] = near(rgb(p, (y + win.y0) * p.w + x + win.x0), bg, CONTENT_TOL) ? 0 : 1;
  // dilate: a pixel joins if content lies within joinX horizontally / joinY vertically
  const joined = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!content[y * W + x]) continue;
      // one-sided: content pixels at most joinX apart (joinY lines apart) end up in one joined run
      for (let dy = 0; dy <= joinY; dy++) for (let dx = 0; dx <= joinX; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) joined[yy * W + xx] = 1;
      }
    }
  }
  // The point may sit in the white space beside the text it means: start from the nearest joined pixel.
  const start = nearestSet(content, W, H, px - win.x0, py - win.y0, radius);
  if (start === undefined) return undefined;
  const seen = new Uint8Array(W * H);
  const stack = [start];
  seen[start] = 1;
  let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % W, y = (i - x) / W;
    if (content[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    for (const n of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
      if (n >= 0 && !seen[n] && joined[n]) { seen[n] = 1; stack.push(n); }
    }
  }
  if (x1 < 0 || y1 - y0 + 1 > MAX_CLUSTER_LINES * Math.max(glyphH, 14)) return undefined; // ran into other parts
  return { x: x0 + win.x0, y: y0 + win.y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Index of the set cell nearest to (sx, sy) within `radius` (square rings outward), if any. */
function nearestSet(a: Uint8Array, W: number, H: number, sx: number, sy: number, radius: number): number | undefined {
  for (let r = 0; r <= radius; r++) {
    for (let y = sy - r; y <= sy + r; y++) {
      for (let x = sx - r; x <= sx + r; x++) {
        if (Math.max(Math.abs(x - sx), Math.abs(y - sy)) !== r || x < 0 || y < 0 || x >= W || y >= H) continue;
        if (a[y * W + x]) return y * W + x;
      }
    }
  }
  return undefined;
}

/** The most common (quantized) color in the (2r+1)² window around a pixel. */
export function modeAround(p: Pixels, x: number, y: number, r = 2): Rgb {
  const counts = new Map<string, { n: number; c: Rgb }>();
  for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
    if (xx < 0 || yy < 0 || xx >= p.w || yy >= p.h) continue;
    const c = rgb(p, yy * p.w + xx);
    const k = c.map((v) => v >> 3).join(",");
    const e = counts.get(k) ?? { n: 0, c };
    e.n++;
    counts.set(k, e);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0].c;
}

/** c lies (within 16 per channel) on the straight blend between colors a and b: anti-aliasing of a on b. */
export function blendOf(c: Rgb, a: Rgb, b: Rgb): boolean {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = len ? Math.min(1, Math.max(0, ((c[0] - a[0]) * d[0] + (c[1] - a[1]) * d[1] + (c[2] - a[2]) * d[2]) / len)) : 0;
  return near(c, [a[0] + t * d[0], a[1] + t * d[1], a[2] + t * d[2]], 16);
}

