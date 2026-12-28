/**
 * layout-block-media.ts — #856 (ADR-0044 D4): the ```layout block's pictures and simple vector drawings.
 *
 * - `<img src="data:image/…" alt="…" style="width; height; object-fit; border-radius">` — the src passes the
 *   SAME gate as a Markdown image (slide-schema.isSafeImageSrc: data URI only, size cap — ADR-0016 M6), the
 *   aspect is read from the bytes (image-intrinsic), and the crop/letterbox is visual-placement.fitImageInBox
 *   — the one rule the Markdown image already uses (R8).
 * - `<svg viewBox="…">` with rect / circle / ellipse / line / polyline / polygon / path; `fill` / `stroke` are
 *   theme tokens (or `none`), `stroke-width` is in viewBox units; `fill-opacity` / `stroke-opacity` / `opacity`,
 *   `stroke-dasharray` and `marker-start` / `marker-end` (an arrowhead or a dot) as PowerPoint draws them
 *   (path-line). `<text>` is layout-block-svg-text; layout-block-svg lays out and paints the whole drawing.
 *
 * Pure logic (R2).
 */
import { isSafeImageSrc } from "./slide-schema";
import { intrinsicImageSize } from "./image-intrinsic";
import { parseColor, type ColorRef } from "./layout-block-color";
import type { LIssue, LStyle } from "./layout-block-parse";
import type { SvgText } from "./layout-block-svg-text";
import type { LineEnd } from "./path-line";
import type { SvgNode } from "./svg-path-geom";

export interface SvgShape {
  node: SvgNode; fill: ColorRef | null; stroke?: ColorRef; sw: number;
  fillOpacity?: number; strokeOpacity?: number;
  /** `stroke-dasharray`, in viewBox units. */
  dash?: number[];
  start?: LineEnd; end?: LineEnd;
}
/** A drawing's elements in paint order. */
export type SvgItem = SvgShape | SvgText;
export const isSvgText = (i: SvgItem): i is SvgText => "t" in i;

export type MediaNode =
  | { t: "img"; src: string; alt: string; aspect?: number; style: LStyle }
  | { t: "svg"; vb: [number, number, number, number]; shapes: SvgItem[]; style: LStyle };

const SHAPE_ATTRS: Record<string, readonly string[]> = {
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"],
  polyline: ["points"],
  polygon: ["points"],
  path: ["d"],
};
const PAINT_ATTRS = ["fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "opacity", "stroke-dasharray"];
const MARKER_ATTRS = ["marker-start", "marker-end"];
/** Open outlines: the ones a line end can be drawn on (a path may be closed; path-line then draws none). */
const LINE_TAGS = new Set(["line", "polyline", "path"]);
export const SVG_SHAPE_TAGS = new Set(Object.keys(SHAPE_ATTRS));
/** Embeddable as PPTX media as-is (slide-figure-ooxml.dataUriToImage reads base64 only; SVG has no raster). */
const RASTER_B64 = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i;
const GEOM_VALUE = /^[-+0-9.eE\s,]*$/;
const PATH_VALUE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/;

/** `<img>` → node, or undefined (reported) when the src is not a safe embedded image. */
export function imgNode(attrs: Record<string, string>, style: LStyle, issues: LIssue[]): MediaNode | undefined {
  for (const a of Object.keys(attrs)) if (a !== "src" && a !== "alt" && a !== "style") issues.push({ code: "attr", message: `使えない属性です（無視しました）: <img ${a}>` });
  const src = attrs.src ?? "";
  if (!isSafeImageSrc(src) || !RASTER_B64.test(src)) {
    issues.push({ code: "tag", message: "画像は PNG・JPEG・GIF・WebP・BMP の base64 データ URI だけ使えます（<img> を無視しました）" });
    return undefined;
  }
  const px = intrinsicImageSize(src);
  return { t: "img", src, alt: attrs.alt ?? "", aspect: px ? px.w / px.h : undefined, style };
}

/** `<svg>` opening tag → an empty drawing frame, or undefined (reported) without a usable viewBox. */
export function svgNode(attrs: Record<string, string>, style: LStyle, issues: LIssue[]): (MediaNode & { t: "svg" }) | undefined {
  for (const a of Object.keys(attrs)) if (a !== "viewbox" && a !== "style") issues.push({ code: "attr", message: `使えない属性です（無視しました）: <svg ${a}>` });
  const vb = (attrs.viewbox ?? "").trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || vb[2] <= 0 || vb[3] <= 0) {
    issues.push({ code: "tag", message: "<svg> には viewBox=\"0 0 幅 高さ\" が要ります（無視しました）" });
    return undefined;
  }
  return { t: "svg", vb: vb as [number, number, number, number], shapes: [], style };
}

const paint = (v: string | undefined, issues: LIssue[], what: string): ColorRef | null | undefined => {
  if (v === undefined) return undefined;
  if (v.trim().toLowerCase() === "none") return null;
  const c = parseColor(v);
  if (!c) issues.push({ code: "color", message: `色はテーマの値（var(--accent1) など）か none だけ使えます: ${what}="${v}"` });
  return c ?? undefined;
};

/** `fill-opacity` etc.: 0–1 or a percentage. */
function opacityOf(v: string | undefined, issues: LIssue[], what: string): number | undefined {
  if (v === undefined) return undefined;
  const m = v.trim().match(/^(\d+\.?\d*|\.\d+)(%?)$/);
  const n = m ? Number(m[1]) / (m[2] ? 100 : 1) : NaN;
  if (n >= 0 && n <= 1) return n;
  issues.push({ code: "tag", message: `透明度は 0〜1 で書いてください（無視しました）: ${what}="${v}"` });
  return undefined;
}
const times = (a: number | undefined, b: number | undefined) => (a === undefined ? b : b === undefined ? a : a * b);

function dashOf(v: string | undefined, issues: LIssue[]): number[] | undefined {
  if (v === undefined || v.trim().toLowerCase() === "none") return undefined;
  const n = v.trim().split(/[\s,]+/).map(Number);
  if (n.every((x) => Number.isFinite(x) && x >= 0) && n.some((x) => x > 0)) return n;
  issues.push({ code: "tag", message: `破線は「線の長さ すき間」の数字で書いてください（無視しました）: stroke-dasharray="${v}"` });
  return undefined;
}

/** `marker-end="url(#arrow)"` as in SVG, or just `arrow`. The head is PowerPoint's own: a triangle, or a dot for a
 *  marker named dot / circle / oval. */
function markerOf(v: string | undefined, issues: LIssue[], what: string): LineEnd | undefined {
  if (v === undefined || v.trim().toLowerCase() === "none") return undefined;
  const name = v.trim().match(/^(?:url\(\s*['"]?#([\w-]+)['"]?\s*\)|(arrow|dot))$/i);
  if (name) return /dot|circle|oval/i.test(name[1] ?? name[2]) ? "oval" : "triangle";
  issues.push({ code: "tag", message: `線の端は arrow か dot だけ使えます（無視しました）: ${what}="${v}"` });
  return undefined;
}

/** One shape element inside `<svg>` → a shape (geometry attributes only; anything else reported). */
export function svgShape(tag: string, attrs: Record<string, string>, issues: LIssue[]): SvgShape | undefined {
  const allowed = SHAPE_ATTRS[tag];
  const geom: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (allowed.includes(k)) {
      if (!(k === "d" ? PATH_VALUE : GEOM_VALUE).test(v)) { issues.push({ code: "tag", message: `図形の値が読めません: <${tag} ${k}>` }); return undefined; }
      geom[k] = v;
    } else if (!PAINT_ATTRS.includes(k) && !(LINE_TAGS.has(tag) && MARKER_ATTRS.includes(k))) issues.push({ code: "attr", message: `使えない属性です（無視しました）: <${tag} ${k}>` });
  }
  const fill = paint(attrs.fill, issues, "fill");
  const stroke = paint(attrs.stroke, issues, "stroke");
  const sw = Number(attrs["stroke-width"] ?? 1);
  const all = opacityOf(attrs.opacity, issues, "opacity");
  const fillOpacity = times(opacityOf(attrs["fill-opacity"], issues, "fill-opacity"), all);
  const strokeOpacity = times(opacityOf(attrs["stroke-opacity"], issues, "stroke-opacity"), all);
  const dash = dashOf(attrs["stroke-dasharray"], issues);
  const [start, end] = LINE_TAGS.has(tag) ? MARKER_ATTRS.map((k) => markerOf(attrs[k], issues, k)) : [];
  return {
    node: [tag, geom], fill: fill === undefined ? (tag === "line" || tag === "polyline" ? null : { token: "accent1" }) : fill, stroke: stroke ?? undefined, sw: Number.isFinite(sw) && sw >= 0 ? sw : 1,
    ...(fillOpacity !== undefined ? { fillOpacity } : {}), ...(strokeOpacity !== undefined ? { strokeOpacity } : {}),
    ...(dash ? { dash } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}),
  };
}
