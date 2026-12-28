/**
 * ooxml-geom.ts — PURE geometry for the preview extractor: group-shape child→slide coordinate
 * transforms (`<p:grpSp>` chOff/chExt → off/ext) and custGeom `<a:arcTo>` → an SVG arc. Split out of
 * template-loader.ts (already >400 lines, R1) and kept pure — string/number in, plain data out; no
 * DOM/Tauri (R2). Preview-only (the exported PPTX keeps the original group/arc geometry natively).
 */
import { EMU_PER_INCH } from "./ooxml-resolve";

const round = (n: number): number => Math.round(n * 100) / 100;

/** An affine EMU transform, per axis: slideEmu = s·localEmu + t. `rot` (#1119, a rotated ancestor group): the result is
 *  then turned by `rot` degrees, clockwise, about (px, py). Absent = not rotated. */
export interface Xf { sx: number; sy: number; tx: number; ty: number; rot?: number; px?: number; py?: number }
export const IDENTITY_XF: Xf = { sx: 1, sy: 1, tx: 0, ty: 0 };

/** The child→parent transform of a `<p:grpSp>` from its `<a:xfrm>` (off/ext + chOff/chExt): a child
 *  point in the group's CHILD space maps to parent space as off + (child − chOff)·(ext/chExt).
 *  `flipH`/`flipV` on the opening `<a:xfrm>` (#241) mirror that mapping about the CENTER of the
 *  group's own off/ext box: negate the axis's scale and add `ext` to the translate — tx becomes
 *  `off + ext − chOff·sx` (sx already negative), so a child at chOff lands at the box's FAR edge
 *  instead of its near one. A downstream negative sx/sy is handled generically by `transformRect`
 *  (normalizes the rect) and by `composeXf` (sign multiplication composes nested flips correctly,
 *  including a double flip canceling back out — no separate flip-flag plumbing needed, R8). */
export function parseGroupXf(grpSpPr: string): Xf | undefined {
  const xfrm = grpSpPr.match(/<a:xfrm[^>]*>[\s\S]*?<\/a:xfrm>/)?.[0];
  if (!xfrm) return undefined;
  const openTag = xfrm.match(/<a:xfrm[^>]*>/)?.[0] ?? "";
  const off = xfrm.match(/<a:off x="(-?\d+)" y="(-?\d+)"/);
  const ext = xfrm.match(/<a:ext cx="(\d+)" cy="(\d+)"/);
  const chOff = xfrm.match(/<a:chOff x="(-?\d+)" y="(-?\d+)"/);
  const chExt = xfrm.match(/<a:chExt cx="(\d+)" cy="(\d+)"/);
  if (!off || !ext || !chOff || !chExt) return undefined;
  const flipH = /\bflipH="1"/.test(openTag), flipV = /\bflipV="1"/.test(openTag);
  const scaleX = +ext[1] / (+chExt[1] || 1), scaleY = +ext[2] / (+chExt[2] || 1);
  const sx = flipH ? -scaleX : scaleX, sy = flipV ? -scaleY : scaleY;
  const { rot } = parseSpin(openTag);
  return {
    sx, sy,
    tx: +off[1] + (flipH ? +ext[1] : 0) - +chOff[1] * sx,
    ty: +off[2] + (flipV ? +ext[2] : 0) - +chOff[2] * sy,
    ...(rot ? { rot, px: +off[1] + +ext[1] / 2, py: +off[2] + +ext[2] / 2 } : {}),
  };
}

/** How a shape is turned in its box: mirrored first, then rotated `rot` degrees clockwise about the box's centre. */
export interface Spin { rot: number; flipH: boolean; flipV: boolean }
const UPRIGHT: Spin = { rot: 0, flipH: false, flipV: false };

const normDeg = (deg: number): number => { const d = Math.round((((deg % 360) + 360) % 360) * 1000) / 1000; return d === 360 ? 0 : d; };

/** rot / flipH / flipV of the first `<a:xfrm>` in `xml` (rot is written in 60000ths of a degree). */
export function parseSpin(xml: string): Spin {
  const tag = xml.match(/<a:xfrm\b[^>]*>/)?.[0] ?? "";
  const on = (name: string) => new RegExp(`\\b${name}="(?:1|true)"`).test(tag);
  return { rot: normDeg(+(tag.match(/\brot="(-?\d+)"/)?.[1] ?? 0) / 60000), flipH: on("flipH"), flipV: on("flipV") };
}

/** (x, y) turned `deg` degrees clockwise (y points down) about (px, py). */
export function rotatePoint(x: number, y: number, px: number, py: number, deg: number): { x: number; y: number } {
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), dx = x - px, dy = y - py;
  return { x: px + dx * cos - dy * sin, y: py + dx * sin + dy * cos };
}

/** A child's own angle as seen on the slide: under a mirrored parent it turns the other way. */
const netRot = (xf: Xf, own: number): number => normDeg((xf.rot ?? 0) + (xf.sx < 0 !== xf.sy < 0 ? -own : own));
/** Lying on its side (45°..135°, 225°..315°): its width runs along the parent's y axis, so it takes the y scale. */
const sideways = (deg: number): boolean => deg % 180 >= 45 && deg % 180 < 135;

/** Where a shape lands on the slide (inches): its box BEFORE turning, and how it is turned about the box's centre.
 *  Without any rotation the box is exactly `transformRect`'s. */
export function placeShape(xf: Xf, xEmu: number, yEmu: number, cxEmu: number, cyEmu: number, own: Spin = UPRIGHT): { x: number; y: number; w: number; h: number } & Spin {
  const spin = { rot: netRot(xf, own.rot), flipH: own.flipH !== xf.sx < 0, flipV: own.flipV !== xf.sy < 0 };
  if (!xf.rot && !sideways(own.rot)) return { ...transformRect(xf, xEmu, yEmu, cxEmu, cyEmu), ...spin };
  const [kx, ky] = sideways(own.rot) ? [xf.sy, xf.sx] : [xf.sx, xf.sy];
  const w = Math.abs(kx * cxEmu), h = Math.abs(ky * cyEmu);
  const c = rotatePoint(xf.sx * (xEmu + cxEmu / 2) + xf.tx, xf.sy * (yEmu + cyEmu / 2) + xf.ty, xf.px ?? 0, xf.py ?? 0, xf.rot ?? 0);
  return { x: (c.x - w / 2) / EMU_PER_INCH, y: (c.y - h / 2) / EMU_PER_INCH, w: w / EMU_PER_INCH, h: h / EMU_PER_INCH, ...spin };
}

/** Compose parent∘child so a nested group's children map straight to slide space. */
export function composeXf(p: Xf, g: Xf): Xf {
  if (p.rot || g.rot) {
    // #1119: follow the group's centre (any point does when the group itself is upright: take its child origin).
    const side = sideways(g.rot ?? 0);
    const sx = Math.sign(p.sx) * Math.abs(side ? p.sy : p.sx) * g.sx, sy = Math.sign(p.sy) * Math.abs(side ? p.sx : p.sy) * g.sy;
    const gx = g.px ?? g.tx, gy = g.py ?? g.ty;
    const local = { x: g.sx ? (gx - g.tx) / g.sx : 0, y: g.sy ? (gy - g.ty) / g.sy : 0 };
    const c = rotatePoint(p.sx * gx + p.tx, p.sy * gy + p.ty, p.px ?? 0, p.py ?? 0, p.rot ?? 0);
    return { sx, sy, tx: c.x - sx * local.x, ty: c.y - sy * local.y, rot: netRot(p, g.rot ?? 0), px: c.x, py: c.y };
  }
  return { sx: p.sx * g.sx, sy: p.sy * g.sy, tx: p.sx * g.tx + p.tx, ty: p.sy * g.ty + p.ty };
}

/** Apply an Xf to an EMU rect (off + ext) → inches. A flipped axis (#241: negative sx/sy from
 *  `parseGroupXf`) makes the raw scaled width/height negative — the "near" corner it's anchored to is
 *  then the rect's right/bottom edge, not its left/top. Normalize so x/y always denote the top-left
 *  corner and w/h stay non-negative, same as the unflipped case (a non-negative xf.sx/sy leaves this
 *  branch a no-op, so unflipped output is unchanged). */
export function transformRect(xf: Xf, xEmu: number, yEmu: number, cxEmu: number, cyEmu: number): { x: number; y: number; w: number; h: number } {
  const rawX = (xf.sx * xEmu + xf.tx) / EMU_PER_INCH;
  const rawY = (xf.sy * yEmu + xf.ty) / EMU_PER_INCH;
  const rawW = (xf.sx * cxEmu) / EMU_PER_INCH;
  const rawH = (xf.sy * cyEmu) / EMU_PER_INCH;
  return {
    x: rawW < 0 ? rawX + rawW : rawX,
    y: rawH < 0 ? rawY + rawH : rawY,
    w: Math.abs(rawW),
    h: Math.abs(rawH),
  };
}

/** The children of a `<p:grpSp>` block (as returned by `topLevelBlocks`), with the group's OWN
 *  opening/closing wrapper tags and its `<p:grpSpPr>` (own xfrm, not a child) stripped. Recursing on
 *  `grpBlock` itself (minus only grpSpPr) left the outer `<p:grpSp>…</p:grpSp>` wrapper intact, so the
 *  very next `topLevelBlocks` call re-matched the whole block as if it were its own nested child group
 *  — with grpSpPr already gone, `parseGroupXf` failed on it and the ENTIRE group's contents (every
 *  real child) were silently dropped. This is why group recursion must strip the wrapper before the
 *  caller recurses (#142). */
export function groupChildren(grpBlock: string, grpSpPr: string): string {
  const openEnd = grpBlock.indexOf(">") + 1;
  const closeStart = grpBlock.lastIndexOf("</p:grpSp>");
  return grpBlock.slice(openEnd, closeStart).replace(grpSpPr, "");
}

/** The FIRST `<tag …>…</tag>` property block in `xml`, tolerating attributes on the opening tag.
 *  PowerPoint-authored parts write `<p:spPr bwMode="auto">` / `<p:grpSpPr bwMode="auto">`; the old
 *  attribute-less literals missed those, so parseGroupXf saw no xfrm and the walker skipped ENTIRE
 *  groups (and spToDeco found no off/ext → dropped the shape) on real-world templates (#225). Only
 *  for non-self-nesting tags (spPr/grpSpPr) — a lazy match would mis-close a nestable one. */
export function propBlock(xml: string, tag: string): string | undefined {
  return xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*?</${tag}>`))?.[0];
}

/** The top-level `<tag>…</tag>` blocks in `xml`, matched with DEPTH counting so a same-tag nested
 *  inside another (a group within a group) is captured as ONE outer block — a lazy regex would
 *  mis-split it at the first inner close tag. */
export function topLevelBlocks(xml: string, tag: string): string[] {
  const open = new RegExp(`<${tag}(?:\\s[^>]*)?>`, "g");
  const close = `</${tag}>`;
  const tokens: { i: number; len: number; open: boolean }[] = [];
  for (const m of xml.matchAll(open)) tokens.push({ i: m.index ?? 0, len: m[0].length, open: true });
  for (let i = xml.indexOf(close); i !== -1; i = xml.indexOf(close, i + 1)) tokens.push({ i, len: close.length, open: false });
  tokens.sort((a, b) => a.i - b.i);
  const blocks: string[] = [];
  let depth = 0, start = -1;
  for (const t of tokens) {
    if (t.open) { if (depth === 0) start = t.i; depth++; }
    else if (depth > 0) { depth--; if (depth === 0 && start >= 0) { blocks.push(xml.slice(start, t.i + t.len)); start = -1; } }
  }
  return blocks;
}

/** `xml` without the shapes, pictures and groups the author hid in PowerPoint's selection pane (#1135). */
export function withoutHidden(xml: string): string {
  const HIDDEN = /^<p:cNvPr\b[^>]*\bhidden="(?:1|true)"/;
  if (!/<p:cNvPr\b[^>]*\bhidden="/.test(xml)) return xml;
  const isHidden = (block: string) => HIDDEN.test(block.slice(block.indexOf("<p:cNvPr"))); // a group's own name comes first
  let out = "", at = 0;
  const flat = (s: string) => s.replace(/<p:(sp|pic|cxnSp)>[\s\S]*?<\/p:\1>/g, (b) => (isHidden(b) ? "" : b));
  for (const grp of topLevelBlocks(xml, "p:grpSp")) {
    const start = xml.indexOf(grp, at);
    const inner = grp.indexOf(">") + 1, end = grp.lastIndexOf("</p:grpSp>");
    out += flat(xml.slice(at, start)) + (isHidden(grp) ? "" : grp.slice(0, inner) + withoutHidden(grp.slice(inner, end)) + grp.slice(end));
    at = start + grp.length;
  }
  return out + flat(xml.slice(at));
}

/** custGeom `<a:arcTo wR hR stAng swAng>` → an SVG "A …" segment + the new current point. OOXML: the
 *  pen sits on an ellipse (radii wR,hR) at angle stAng, and the arc sweeps by swAng (both 60000ths of
 *  a degree). Center = cur − (wR·cosθ, hR·sinθ); end = center + (wR·cos(θ+Δ), hR·sin(θ+Δ)). */
export function arcToSvg(
  cur: { x: number; y: number }, wR: number, hR: number, stAng60k: number, swAng60k: number,
): { seg: string; end: { x: number; y: number } } {
  const rad = (a: number) => (a / 60000) * (Math.PI / 180);
  const st = rad(stAng60k), sw = rad(swAng60k);
  const cx = cur.x - wR * Math.cos(st), cy = cur.y - hR * Math.sin(st);
  const ex = cx + wR * Math.cos(st + sw), ey = cy + hR * Math.sin(st + sw);
  const large = Math.abs(swAng60k) / 60000 > 180 ? 1 : 0;
  const sweep = swAng60k > 0 ? 1 : 0;
  // Round the end point too — it becomes the pen position for the next segment, so it must match the
  // coordinates actually drawn (and it keeps float noise like cos(90°)≈6e-15 out of the path).
  const end = { x: round(ex), y: round(ey) };
  return { seg: `A${round(wR)} ${round(hR)} 0 ${large} ${sweep} ${end.x} ${end.y} `, end };
}

/** Give a shape its own geometry (EMU): replace its `<a:xfrm>`, or give an inheriting `<p:spPr/>` /
 *  xfrm-less `<p:spPr>` an explicit one. Shared by layout-augment (cloned body slots) and
 *  body-arrange-layout (#855: the body text's narrowed box). */
export function withShapeXfrm(sp: string, r: { x: number; y: number; cx: number; cy: number }): string {
  const xfrm = `<a:xfrm><a:off x="${r.x}" y="${r.y}"/><a:ext cx="${r.cx}" cy="${r.cy}"/></a:xfrm>`;
  if (/<p:spPr\b[^>]*>(?:(?!<\/p:spPr>)[\s\S])*?<a:xfrm\b/.test(sp)) return sp.replace(/<a:xfrm\b[^>]*>[\s\S]*?<\/a:xfrm>/, xfrm);
  if (/<p:spPr\s*\/>/.test(sp)) return sp.replace(/<p:spPr\s*\/>/, `<p:spPr>${xfrm}</p:spPr>`);
  return sp.replace(/(<p:spPr\b[^>]*>)/, `$1${xfrm}`);
}
