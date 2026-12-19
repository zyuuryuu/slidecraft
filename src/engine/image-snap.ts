/**
 * image-snap.ts — #858: put a mark EXACTLY on the UI part of a screenshot that a rough point falls on.
 *
 * An AI (or a person) that looks at a screenshot can say "the Save button is about here" but not where its
 * edges are, so a hand-written `x% y% w% h%` box is usually off. snapAt takes that rough point and finds
 * the part from the pixels:
 *
 *   1. ELEMENT — flood-fill the color under the point (tolerance COLOR_TOL against the seed color). A solid
 *      region that fills most of its bounding box is a part: a button, an input's interior, a badge, a card
 *      bounded by its border. Its box is the answer.
 *   2. TEXT / ICON ON AN ELEMENT — the point hit a glyph or a thin stroke (small or sparse region): find the
 *      color around it (the background it is drawn on) and flood-fill THAT. If the background is a closed
 *      part (a button's fill), that part is the answer: pointing at the label means the button.
 *   3. TEXT / ICON ON THE PAGE — the background is the page itself (too large): the answer is the cluster
 *      of content pixels around the point (a link, a label, an icon), joined horizontally across letter and
 *      word gaps but not across lines.
 *   4. Nothing — the point is on empty page background: no snap, and the reason says so.
 *
 * Deterministic and pure (R2): the caller decodes the pixels (MCP layer) and stores the result as plain
 * `x% y% w% h%`, so rendering never depends on pixels.
 */

export interface Pixels { w: number; h: number; data: Uint8ClampedArray } // RGBA, row-major
export interface PxBox { x: number; y: number; w: number; h: number }
/** What to choose when the point is on text / an icon inside a part: the part ("part": the button, the row)
 *  or the text itself ("text"). Unset = decide by size (meantAlone). */
export type SnapPrefer = "part" | "text";
export type SnapResult =
  | { box: PxBox; how: "element" | "element-behind-text" | "content" }
  | { error: string };

/** Max per-channel differences that count as "the same color", tried loosest first: a loose one absorbs
 *  gradients and anti-aliasing; a tight one separates a low-contrast part (a selected menu row, a white card
 *  on an off-white page) or seals a rounded corner whose anti-aliased pixels leak a loose fill. */
const TOLERANCES = [24, 12, 5, 3];
const COLOR_TOL = TOLERANCES[0];
/** Tried before TOLERANCES: neighbor-to-neighbor steps of at most GRADIENT.step (and GRADIENT.tol from the
 *  seed) follow a gradient fill to its edge while still stopping at a 1-step color change, so it also
 *  separates a slightly different row / menu item from its neighbor. */
const GRADIENT = { tol: 80, step: 4 };
const MAX_REGION = 0.35; // a region larger than this share of the image is page background, not a part
const SOLID = 0.55; // region area / bbox area at or above this = a solid part (holes for its text allowed)
const MIN_PART = { w: 14, h: 10 }; // smaller than this is a glyph / stroke, not a part (px)
const PAD = 3; // px of room between the part and the mark's outline
const CONTENT_TOL = 12; // a pixel farther than this from the background color is content (text, icon)
const MAX_CLUSTER_LINES = 4; // a "content" cluster taller than this many glyph heights is not one item
const NEAR_RADIUS = 12; // px: a point this close to text / an icon still means it
const MAX_BORDER = 3; // px: thickest border absorbed into a part
const HOLE_MAX = 40; // px: a hole in a stroke (icon ring, letter) is at most this big
/** Content (an icon, a word) under the point is meant on its own instead of the plain part it sits in when
 *  it is tiny next to that part, or small next to a BAR / PANEL (a part spanning most of the image). */
const TINY_INSIDE = 0.015;
const SMALL_IN_BAR = 0.05;
const BAR_SPAN = 0.8;
const PANEL_LINES = 4;
const TINY_FRAGMENT = 30; // px²: a fill smaller than this under the point is a piece of an anti-aliased glyph
const EXACT_TOL = 2; // a pixel this close to the fill color is the fill itself, not anti-aliasing
const CLEAR_SEED_RADIUS = 8; // px searched for a fill's start pixel clear of glyphs (dense text on a button)
const HOLE_TOL = 4; // a hole's color reappears EXACTLY beyond its stroke (an off-white page around a white button does not)
const HOLE_GAP = 4; // px beyond the hole's edge where the same color reappears for a thin stroke

type Rgb = [number, number, number];

/** The pixel's color composited over white (transparent screenshot areas read as white). */
function rgb(p: Pixels, i: number): Rgb {
  const a = p.data[i * 4 + 3] / 255;
  const c = (k: number) => Math.round(p.data[i * 4 + k] * a + 255 * (1 - a));
  return [c(0), c(1), c(2)];
}
const diff = (a: Rgb, b: Rgb) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const near = (a: Rgb, b: Rgb, tol = COLOR_TOL) => diff(a, b) <= tol;

interface Region { box: PxBox; area: number; huge: boolean }

/** 4-connected flood fill of pixels near `color`, from (sx, sy). Stops early once it is "huge". */
export function fill(p: Pixels, sx: number, sy: number, color: Rgb, tol = COLOR_TOL, step = 255): Region {
  const seen = new Uint8Array(p.w * p.h);
  const limit = MAX_REGION * p.w * p.h;
  const stack = [sy * p.w + sx];
  let x0 = sx, x1 = sx, y0 = sy, y1 = sy, area = 0;
  let ex0 = sx, ex1 = sx, ey0 = sy, ey1 = sy;
  seen[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % p.w;
    const y = (i - x) / p.w;
    area++;
    if (area > limit) return { box: { x: 0, y: 0, w: p.w, h: p.h }, area, huge: true };
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    const here = step < 255 ? rgb(p, i) : color;
    const next = [x > 0 ? i - 1 : -1, x < p.w - 1 ? i + 1 : -1, y > 0 ? i - p.w : -1, y < p.h - 1 ? i + p.w : -1];
    for (const n of next) {
      if (n < 0 || seen[n]) continue;
      const c = rgb(p, n);
      const ref = step < 255 ? here : color;
      const exact = near(c, ref, EXACT_TOL);
      if (!near(c, color, tol) || !near(c, here, step)) continue;
      if (exact || clearAround(p, n, step < 255 ? c : color, step < 255 ? 2 * step : tol)) {
        seen[n] = 1;
        stack.push(n);
      } else {
        // the fill's color but held back by the seal (an anti-aliased edge pixel): still the part's extent
        const nx = n % p.w, ny = (n - nx) / p.w;
        if (nx < ex0) ex0 = nx; if (nx > ex1) ex1 = nx; if (ny < ey0) ey0 = ny; if (ny > ey1) ey1 = ny;
      }
    }
  }
  // Held-back edge pixels widen the box by at most the 1 px they sit beyond the taken ones.
  const bx0 = Math.max(Math.min(x0, ex0), x0 - 1), bx1 = Math.min(Math.max(x1, ex1), x1 + 1);
  const by0 = Math.max(Math.min(y0, ey0), y0 - 1), by1 = Math.min(Math.max(y1, ey1), y1 + 1);
  return { box: { x: bx0, y: by0, w: bx1 - bx0 + 1, h: by1 - by0 + 1 }, area, huge: false };
}

/** All 4 neighbors of pixel i are near `color`. A fill takes a pixel that is only NEARLY its color (not
 *  within EXACT_TOL) only if this holds, so it never slips through the faint anti-aliased pixels of a thin
 *  outline (a 1 px rounded border, whose corner pixels are close to both the fill inside and the
 *  same-colored area outside), while plain fill between dense glyphs still flows. The ≤1 px this keeps off
 *  an edge is given back from the held-back pixels (fill). */
function clearAround(p: Pixels, i: number, color: Rgb, tol: number): boolean {
  const x = i % p.w;
  for (const n of [x > 0 ? i - 1 : -1, x < p.w - 1 ? i + 1 : -1, i - p.w, i + p.w]) {
    if (n >= 0 && n < p.w * p.h && !near(rgb(p, n), color, tol)) return false;
  }
  return true;
}

const isPart = (r: Region) => !r.huge && r.box.w >= MIN_PART.w && r.box.h >= MIN_PART.h && r.area / (r.box.w * r.box.h) >= SOLID;

/** The most common color (quantized) on the ring just outside `b`, and one pixel of it. */
function surrounding(p: Pixels, b: PxBox): { color: Rgb; at: [number, number] } | undefined {
  const counts = new Map<string, { n: number; color: Rgb; at: [number, number] }>();
  const r = 3;
  for (let y = b.y - r; y < b.y + b.h + r; y++) {
    for (let x = b.x - r; x < b.x + b.w + r; x++) {
      const ring = x < b.x - 1 || x > b.x + b.w || y < b.y - 1 || y > b.y + b.h;
      if (!ring || x < 0 || y < 0 || x >= p.w || y >= p.h) continue;
      const c = rgb(p, y * p.w + x);
      const key = c.map((v) => v >> 4).join(",");
      const e = counts.get(key) ?? { n: 0, color: c, at: [x, y] as [number, number] };
      e.n++;
      counts.set(key, e);
    }
  }
  const best = [...counts.values()].sort((a, b2) => b2.n - a.n)[0];
  return best && { color: best.color, at: best.at };
}

/** Content pixels (not the background color) around the point, joined across letter / word gaps on the
 *  same line: the box of the cluster the point belongs to (or is nearest to, within the join distance). */
function contentCluster(p: Pixels, px: number, py: number, bg: Rgb, glyphH = 14, radius = NEAR_RADIUS): PxBox | undefined {
  const joinX = Math.max(3, Math.min(6, Math.round(glyphH * 0.45))); // letter + word gaps of body text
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

/** The ring of pixels at distance `d` outside `b` (inside the image). */
function ringColors(p: Pixels, b: PxBox, d: number): Rgb[] {
  const out: Rgb[] = [];
  for (let x = b.x - d; x < b.x + b.w + d; x++) for (const y of [b.y - d, b.y + b.h - 1 + d]) {
    if (x >= 0 && y >= 0 && x < p.w && y < p.h) out.push(rgb(p, y * p.w + x));
  }
  for (let y = b.y - d + 1; y < b.y + b.h - 1 + d; y++) for (const x of [b.x - d, b.x + b.w - 1 + d]) {
    if (x >= 0 && y >= 0 && x < p.w && y < p.h) out.push(rgb(p, y * p.w + x));
  }
  return out;
}
const share = (cs: Rgb[], c: Rgb, tol: number) => (cs.length ? cs.filter((x) => near(x, c, tol)).length / cs.length : 0);

/** A part's fill is usually framed by a border (an input, a checkbox, a card): grow the box over a ring
 *  that is mostly ONE color other than the fill and other than what lies beyond, up to MAX_BORDER px. */
function withBorder(p: Pixels, b: PxBox, fillColor: Rgb): PxBox {
  let box = b;
  for (let t = 0; t < MAX_BORDER; t++) {
    const ring = ringColors(p, box, 1);
    const beyond = ringColors(p, box, 3);
    const c = ring[Math.floor(ring.length / 2)];
    if (!c || near(c, fillColor, 5) || share(ring, c, 16) < 0.6 || share(beyond, c, 16) > 0.6) break;
    box = { x: box.x - 1, y: box.y - 1, w: box.w + 2, h: box.h + 2 };
  }
  return box;
}

/** True when the region is a HOLE in a stroke (the inside of an icon's ring, of an "O"): just beyond the
 *  thin stroke around it lies the same color again. A part's surroundings differ from its fill or are
 *  separated by a wide band (a border is ≤ MAX_BORDER px and is absorbed by withBorder first). */
function isHole(p: Pixels, b: PxBox, fillColor: Rgb): boolean {
  if (b.w > HOLE_MAX || b.h > HOLE_MAX) return false;
  return share(ringColors(p, b, HOLE_GAP), fillColor, HOLE_TOL) > 0.6;
}

/** Flood fills from the point with each tolerance, loosest first; the first one that is a part wins. */
export function partAt(p: Pixels, x: number, y: number, c: Rgb): { region: Region; tol: number } | { page: boolean; first: Region } {
  let first: Region | undefined;
  // A fill only takes pixels clear of other colors (clearAround), so start from a clear pixel of this
  // color next to the point when the point itself touches a glyph.
  const [sx, sy] = clearSeed(p, x, y, c) ?? [x, y];
  for (const [tol, step] of [[GRADIENT.tol, GRADIENT.step], ...TOLERANCES.map((t) => [t, 255])]) {
    const r = fill(p, sx, sy, c, tol, step);
    first ??= r;
    if (isPart(r)) return { region: r, tol };
  }
  return { page: first!.huge, first: first! };
}

function clearSeed(p: Pixels, x: number, y: number, c: Rgb): [number, number] | undefined {
  for (let r = 0; r <= CLEAR_SEED_RADIUS; r++) {
    for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
      if (Math.max(Math.abs(xx - x), Math.abs(yy - y)) !== r || xx < 0 || yy < 0 || xx >= p.w || yy >= p.h) continue;
      const i = yy * p.w + xx;
      if (near(rgb(p, i), c, 3) && clearAround(p, i, c, 3)) return [xx, yy];
    }
  }
  return undefined;
}

function meantAlone(p: Pixels, c: PxBox | undefined, part: PxBox): c is PxBox {
  if (!c) return false;
  const share = (c.w * c.h) / (part.w * part.h);
  const bar = part.w >= BAR_SPAN * p.w || part.h >= BAR_SPAN * p.h;
  const lineInPanel = part.h >= PANEL_LINES * c.h && part.w >= 1.5 * c.w; // a heading / sentence in a dialog
  return share < TINY_INSIDE || (bar && share < SMALL_IN_BAR) || lineInPanel;
}

/** The most common (quantized) color in the (2r+1)² window around a pixel. */
function modeAround(p: Pixels, x: number, y: number, r = 2): Rgb {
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

const pad = (b: PxBox, p: Pixels): PxBox => {
  const x = Math.max(0, b.x - PAD), y = Math.max(0, b.y - PAD);
  return { x, y, w: Math.min(p.w, b.x + b.w + PAD) - x, h: Math.min(p.h, b.y + b.h + PAD) - y };
};

/** The pixel nearest (x, y) within 7 px whose color is near `c`. */
function nearestOfColor(p: Pixels, x: number, y: number, c: Rgb): [number, number] | undefined {
  for (let r = 0; r <= 7; r++) {
    for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
      if (Math.max(Math.abs(xx - x), Math.abs(yy - y)) !== r || xx < 0 || yy < 0 || xx >= p.w || yy >= p.h) continue;
      if (near(rgb(p, yy * p.w + xx), c, 5)) return [xx, yy];
    }
  }
  return undefined;
}

const NO_PART = "点の近くに部品も文字もありません。強調したい部品の上の点を指してください";

/** The UI part under pixel (px, py) — see the module doc. */
export function snapAt(p: Pixels, px: number, py: number, prefer?: SnapPrefer): SnapResult {
  const x = Math.round(px), y = Math.round(py);
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return { error: "点が画像の外です" };
  const seedColor = rgb(p, y * p.w + x);
  const seed = partAt(p, x, y, seedColor);
  if ("region" in seed && !isHole(p, seed.region.box, seedColor)) {
    // A small icon / word INSIDE a big plain part (an icon in a header bar) is what a point in its gaps
    // means; a button's own label is not small next to the button, so the button still wins.
    const c = contentCluster(p, x, y, seedColor, 14, 2);
    let c2: PxBox | undefined;
    const b = seed.region.box;
    if (prefer === "text" ? c ?? (c2 = contentCluster(p, x, y, seedColor)) : prefer !== "part" && meantAlone(p, c, b)) {
      return { box: pad((c ?? c2)!, p), how: "content" };
    }
    return { box: pad(withBorder(p, b, seedColor), p), how: "element" };
  }
  const glyph = "region" in seed ? seed.region : seed.first;
  if (!("region" in seed) && seed.page) {
    // A light anti-aliased pixel at a glyph's edge can be close to BOTH the part's fill and the page: retry
    // from the color the point is mostly surrounded by.
    const local = modeAround(p, x, y);
    if (!near(local, seedColor, 5)) {
      const again = partAt(p, x, y, local);
      if ("region" in again) return { box: pad(withBorder(p, again.region.box, local), p), how: "element-behind-text" };
    }
    // On the page background itself: only nearby content can be meant (the point fell in a gap).
    const c = contentCluster(p, x, y, seedColor);
    return c ? { box: pad(c, p), how: "content" } : { error: NO_PART };
  }
  // A glyph / stroke / hole in one: what is it drawn on?
  // The ring around a fragment of an anti-aliased glyph is mostly other glyph pixels: for a fragment that
  // small, the background is the commonest color of a wider window instead.
  const tiny = glyph.box.w * glyph.box.h < TINY_FRAGMENT;
  const around = tiny ? { color: modeAround(p, x, y, 7), at: undefined } : surrounding(p, glyph.box);
  if (!around) return { error: "点の周りの色を読めません" };
  const inside = (b: PxBox) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
  const at = around.at ?? nearestOfColor(p, x, y, around.color);
  const bg = at ? partAt(p, at[0], at[1], around.color) : { page: false, first: glyph };
  if ("region" in bg && inside(bg.region.box)) {
    // From inside a hole (an icon's hollow middle) the stroke around it is up to half the hole away.
    const reach = "region" in seed ? Math.ceil(Math.max(glyph.box.w, glyph.box.h) / 2) + 2 : 2;
    const c = contentCluster(p, x, y, around.color, Math.max(glyph.box.h, 14), reach);
    const b = bg.region.box;
    if (c && (prefer === "text" || (prefer !== "part" && meantAlone(p, c, b)))) return { box: pad(c, p), how: "content" };
    return { box: pad(withBorder(p, b, around.color), p), how: "element-behind-text" };
  }
  const bgColor = near(around.color, seedColor, 5) && "region" in seed ? surrounding(p, { x: glyph.box.x - 2, y: glyph.box.y - 2, w: glyph.box.w + 4, h: glyph.box.h + 4 })?.color ?? around.color : around.color;
  const cluster = contentCluster(p, x, y, near(bgColor, seedColor, 5) ? seedColor : bgColor, Math.max(glyph.box.h, 14));
  return cluster ? { box: pad(cluster, p), how: "content" } : { box: pad(glyph.box, p), how: "content" };
}
