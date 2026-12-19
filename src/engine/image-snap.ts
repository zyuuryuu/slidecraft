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

import { COLOR_TOL, rgb, near, contentCluster, modeAround, blendOf, type Pixels, type PxBox, type Rgb } from "./image-snap-text";

export type { Pixels, PxBox } from "./image-snap-text";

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
/** Tried before TOLERANCES: neighbor-to-neighbor steps of at most GRADIENT.step (and GRADIENT.tol from the
 *  seed) follow a gradient fill to its edge while still stopping at a 1-step color change, so it also
 *  separates a slightly different row / menu item from its neighbor. */
const GRADIENT = { tol: 80, step: 4 };
const MAX_REGION = 0.35; // a region larger than this share of the image is page background, not a part
const SOLID = 0.55; // region area / bbox area at or above this = a solid part (holes for its text allowed)
const MIN_PART = { w: 14, h: 10 }; // smaller than this is a glyph / stroke, not a part (px)
const PAD = 3; // px of room between the part and the mark's outline
const MAX_BORDER = 3; // px: thickest border absorbed into a part
const HOLE_MAX = 40; // px: a hole in a stroke (icon ring, letter) is at most this big
/** Content (an icon, a word) under the point is meant on its own instead of the plain part it sits in when
 *  it is tiny next to that part, or small next to a BAR / PANEL (a part spanning most of the image). */
const TINY_INSIDE = 0.015;
const SMALL_IN_BAR = 0.05;
const BAR_SPAN = 0.8;
const PANEL_LINES = 4;
const ICON_OTHER = 0.03; // share of an icon's box that may be neither its color, its host's, nor a blend
const HOST_RADIUS = 16; // px searched for the part a glyph / icon is drawn on
const IN_LINE_RADIUS = 6; // px: a point between the glyphs of a line still means that line
const TINY_FRAGMENT = 30; // px²: a fill smaller than this under the point is a piece of an anti-aliased glyph
const EXACT_TOL = 2; // a pixel this close to the fill color is the fill itself, not anti-aliasing
const CLEAR_SEED_RADIUS = 8; // px searched for a fill's start pixel clear of glyphs (dense text on a button)
const HOLE_TOL = 4; // a hole's color reappears EXACTLY beyond its stroke (an off-white page around a white button does not)
const HOLE_GAP = 4; // px beyond the hole's edge where the same color reappears for a thin stroke


interface Region { box: PxBox; area: number; huge: boolean }

/** 4-connected flood fill of pixels near `color`, from (sx, sy). Stops early once it is "huge". */
function fill(p: Pixels, sx: number, sy: number, color: Rgb, tol = COLOR_TOL, step = 255): Region {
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
function partAt(p: Pixels, x: number, y: number, c: Rgb): { region: Region; tol: number } | { page: boolean; first: Region } {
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
  const lineInPanel = part.h >= PANEL_LINES * c.h; // a heading / sentence / menu item in a dialog or panel
  return share < TINY_INSIDE || (bar && share < SMALL_IN_BAR) || lineInPanel;
}

const pad = (b: PxBox, p: Pixels): PxBox => {
  const x = Math.max(0, b.x - PAD), y = Math.max(0, b.y - PAD);
  return { x, y, w: Math.min(p.w, b.x + b.w + PAD) - x, h: Math.min(p.h, b.y + b.h + PAD) - y };
};

/** A solid glyph / icon drawn ON a part (a gear on a button) is "a part" to the fill, but pointing at it
 *  means the part it sits on. It is told from a part that holds content of its own (a selected "JA" chip
 *  with its white label) by its box holding only its own color, the host's color and blends of the two. */
function iconHost(p: Pixels, b: PxBox, color: Rgb): { box: PxBox; color: Rgb } | undefined {
  const around = surrounding(p, b);
  if (!around || near(around.color, color, 12)) return undefined;
  const host = partAt(p, around.at[0], around.at[1], around.color);
  if (!("region" in host)) return undefined;
  const h = host.region.box;
  if (h.x > b.x || h.y > b.y || h.x + h.w < b.x + b.w || h.y + h.h < b.y + b.h || h.w * h.h <= b.w * b.h * 1.5) return undefined;
  let other = 0;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
    if (!blendOf(rgb(p, y * p.w + x), color, around.color)) other++;
  }
  return other <= ICON_OTHER * b.w * b.h ? { box: h, color: around.color } : undefined;
}

/** The part of color `c` that holds (x, y), started from pixels of that color around it, nearest first
 *  (the nearest may be a closed hole inside the icon, e.g. a gear's middle; that is skipped). */
function hostOfColor(p: Pixels, x: number, y: number, c: Rgb, fallback: Region, inner?: PxBox): ReturnType<typeof partAt> {
  const tried: PxBox[] = [];
  const isIn = (b: PxBox, xx: number, yy: number) => xx >= b.x && xx < b.x + b.w && yy >= b.y && yy < b.y + b.h;
  for (let r = 0; r <= HOST_RADIUS && tried.length < 6; r++) {
    for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
      if (Math.max(Math.abs(xx - x), Math.abs(yy - y)) !== r || xx < 0 || yy < 0 || xx >= p.w || yy >= p.h) continue;
      if (!near(rgb(p, yy * p.w + xx), c, 5) || tried.some((b) => isIn(b, xx, yy))) continue;
      const got = partAt(p, xx, yy, c);
      const bigger = !inner || ("region" in got && got.region.box.w * got.region.box.h > 1.5 * inner.w * inner.h);
      if ("region" in got && isIn(got.region.box, x, y) && bigger) return got;
      tried.push("region" in got ? got.region.box : got.first.box);
    }
  }
  return { page: false, first: fallback };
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
    const c = contentCluster(p, x, y, seedColor, 14, IN_LINE_RADIUS);
    let c2: PxBox | undefined;
    const b = seed.region.box;
    if (prefer === "text" ? c ?? (c2 = contentCluster(p, x, y, seedColor)) : prefer !== "part" && meantAlone(p, c, b)) {
      return { box: pad((c ?? c2)!, p), how: "content" };
    }
    const host = prefer === "text" ? undefined : iconHost(p, b, seedColor);
    if (host && (prefer === "part" || !meantAlone(p, b, host.box))) return { box: pad(withBorder(p, host.box, host.color), p), how: "element-behind-text" };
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
  const atBg = around.at && partAt(p, around.at[0], around.at[1], around.color);
  let bg = atBg && "region" in atBg && inside(atBg.region.box) ? atBg : hostOfColor(p, x, y, around.color, glyph);
  // From a hole (an icon's hollow middle) the part the icon sits on is the hole's own color beyond the stroke.
  if (!("region" in bg) && "region" in seed) bg = hostOfColor(p, x, y, seedColor, glyph, glyph.box);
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
