/**
 * ooxml-fill.ts — PURE helpers for the two OOXML fills the preview extractor used to drop:
 * PICTURE fills (`<p:pic>` / `<a:blipFill>`, including the SVG `svgBlip` alternative and non-web
 * primary blips) and GRADIENT fills (`<a:gradFill>` → CSS). Split out of template-loader.ts (already
 * >400 lines, R1) and kept pure — string/zip in, plain data out; no DOM/Tauri (R2) — so the preview
 * and the HTML export share ONE implementation and can never diverge.
 */
import type JSZip from "jszip";
import { EMU_PER_INCH, parseColorRef, resolveColor } from "./ooxml-resolve";
import { intrinsicImageSize } from "./image-intrinsic";

/** Web-renderable image extensions → MIME. Non-web formats (emf/wmf/wdp/tiff) are intentionally
 *  ABSENT: a browser `<img>` can't paint them, so a pic whose primary blip is one of those must fall
 *  back to its `svgBlip` SVG alternative (or be skipped) rather than render a broken image. */
export const IMG_MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  svg: "image/svg+xml", bmp: "image/bmp", webp: "image/webp",
};

const round = (n: number): number => Math.round(n * 100) / 100;

/** Map an XML rels part → { relationshipId → target } for image/media relationships only. */
export function buildRelMap(relsXml: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of relsXml.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    if (/image/i.test(r[0]) || /media\//.test(r[2])) m.set(r[1], r[2]);
  }
  return m;
}

/** Resolve a relationship id → the media bytes as a self-contained `data:` URI, or undefined when the
 *  target is missing OR a non-web format (emf/wmf/wdp/tiff) a browser can't paint. `relDir` is the
 *  owning part's directory (e.g. "ppt/slideLayouts") so a "../media/x.png" target resolves. */
export async function resolveEmbedDataUri(
  rId: string | undefined, relMap: Map<string, string>, relDir: string, zip: JSZip,
): Promise<string | undefined> {
  if (!rId) return undefined;
  const target = relMap.get(rId);
  if (!target) return undefined;
  const path = new URL(target, `file:///${relDir}/`).pathname.replace(/^\/+/, "");
  const file = zip.file(path);
  const mime = IMG_MIME[path.split(".").pop()?.toLowerCase() ?? ""];
  if (!file || !mime) return undefined;
  return `data:${mime};base64,${await file.async("base64")}`;
}

/** The primary `<a:blip r:embed>` and the `<asvg:svgBlip r:embed>` SVG alternative of a pic/blipFill
 *  fragment. PowerPoint writes the raster as the primary and the SVG as an ext; a non-web primary
 *  (EMF/WMF/wdp) is only renderable via its svgBlip, so the caller tries primary then svg. */
export function blipEmbedIds(fragment: string): { primary?: string; svg?: string } {
  return {
    primary: fragment.match(/<a:blip[^>]*\br:embed="([^"]+)"/)?.[1],
    svg: fragment.match(/svgBlip[^>]*\br:embed="([^"]+)"/)?.[1],
  };
}

/** Resolve a `<p:pic>` / `<a:blipFill>` fragment to a renderable `data:` URI, preferring the primary
 *  blip and falling back to the svgBlip when the primary is a non-web format (or absent). */
export async function resolveBlipFillSrc(
  fragment: string, relMap: Map<string, string>, relDir: string, zip: JSZip,
): Promise<string | undefined> {
  const { primary, svg } = blipEmbedIds(fragment);
  return (await resolveEmbedDataUri(primary, relMap, relDir, zip))
    ?? (await resolveEmbedDataUri(svg, relMap, relDir, zip));
}

/** <a:alpha> of the first colour in `fragment`, 0–1. */
const colorAlpha = (fragment: string): number => Number(fragment.match(/<a:alpha val="(\d+)"/)?.[1] ?? 100000) / 100000;

/** How opaque a fill is, 0–1: a solid's alpha, or the mean of a gradient's stops (#1153). */
export function fillAlpha(fill: string): number {
  const stops = fill.match(/<a:gs\b[\s\S]*?<\/a:gs>/g);
  return stops ? stops.reduce((sum, gs) => sum + colorAlpha(gs), 0) / stops.length : colorAlpha(fill);
}

/** The share of the picture (0–1) that falls outside its frame at each edge, or undefined when it just fills it: what
 *  <a:srcRect> cuts off, then where <a:fillRect> puts the rest (#1163). A negative share (the picture is smaller than
 *  its frame) is kept: the picture is then drawn inside the frame. */
export function pictureCrop(pic: string): { l: number; t: number; r: number; b: number } | undefined {
  const rect = (name: string) => {
    const tag = pic.match(new RegExp(`<a:${name}\\b[^>]*>`))?.[0] ?? "";
    const at = (k: string) => Number(tag.match(new RegExp(`\\b${k}="(-?\\d+)"`))?.[1] ?? 0) / 100000;
    return { l: at("l"), t: at("t"), r: at("r"), b: at("b") };
  };
  const c = rect("srcRect"), f = rect("fillRect");
  if (c.l + c.r >= 1 || c.t + c.b >= 1) return undefined;
  if (!(f.l || f.t || f.r || f.b) || f.l + f.r >= 1 || f.t + f.b >= 1) return c.l || c.t || c.r || c.b ? c : undefined;
  /** One axis: the frame spans `span` of the picture and starts at `from`. */
  const axis = (c0: number, c1: number, f0: number, f1: number) => {
    const span = (1 - c0 - c1) / (1 - f0 - f1), from = c0 - f0 * span;
    return [from, 1 - from - span].map((v) => Math.round(v * 1e5) / 1e5);
  };
  const [l, r] = axis(c.l, c.r, f.l, f.r), [t, b] = axis(c.t, c.b, f.t, f.b);
  return { l, t, r, b };
}

const TILE_DPI = 96;

/** Where the copies of a tiled picture (<a:tile>) lie in a box of `w`×`h` inches: the size and place of one of them.
 *  undefined = not tiled, or a picture whose size cannot be read (it is stretched instead). */
export function pictureTile(blipFill: string, src: string, w: number, h: number): { x: number; y: number; w: number; h: number } | undefined {
  const tag = blipFill.match(/<a:tile\b[^>]*>/)?.[0];
  const px = tag && intrinsicImageSize(src);
  if (!tag || !px) return undefined;
  const at = (k: string, otherwise: number) => Number(tag.match(new RegExp(`\\b${k}="(-?\\d+)"`))?.[1] ?? otherwise);
  const tw = (px.w / TILE_DPI) * (at("sx", 100000) / 100000), th = (px.h / TILE_DPI) * (at("sy", 100000) / 100000);
  if (!(tw > 0 && th > 0)) return undefined;
  const algn = tag.match(/\balgn="(\w+)"/)?.[1] ?? "tl";
  const x = /l$/.test(algn) ? 0 : /r$/.test(algn) ? w - tw : (w - tw) / 2;
  const y = /^t/.test(algn) ? 0 : /^b/.test(algn) ? h - th : (h - th) / 2;
  return { x: x + at("tx", 0) / EMU_PER_INCH, y: y + at("ty", 0) / EMU_PER_INCH, w: tw, h: th };
}

type Stop = { color: string; pos: number }; // color = RRGGBB or RRGGBBAA
const STEPS = 8;

/** PowerPoint mixes the colours of two stops whatever their opacity; CSS leaves the colour of a see-through one out.
 *  Where both the colour and the opacity change, the mix is written out as stops in between (#1163). */
function mixedStops(stops: readonly Stop[]): Stop[] {
  const channels = (c: string) => [0, 2, 4, 6].map((i) => parseInt(c.slice(i, i + 2) || "FF", 16));
  return stops.flatMap((s, i) => {
    const next = stops[i + 1];
    if (!next || s.color.slice(0, 6) === next.color.slice(0, 6) || s.color.slice(6) === next.color.slice(6)) return [s];
    const [a, b] = [channels(s.color), channels(next.color)];
    const between = Array.from({ length: STEPS - 1 }, (_, k) => {
      const t = (k + 1) / STEPS;
      return { pos: s.pos + (next.pos - s.pos) * t, color: a.map((v, j) => Math.round(v + (b[j] - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase() };
    });
    return [s, ...between];
  });
}

/** Convert the FIRST `<a:gradFill>` in `fragment` (scope it yourself) into a CSS `linear-gradient` +
 *  its first stop color (a representative solid for a shape rendered as an SVG polygon/path). Returns
 *  undefined when there is no gradient or fewer than two resolvable stops. */
export function gradFillCss(
  fragment: string, theme: Record<string, string>,
): { css: string; first: string } | undefined {
  const grad = fragment.match(/<a:gradFill\b[\s\S]*?<\/a:gradFill>/)?.[0];
  if (!grad) return undefined;
  const stops: Stop[] = [];
  for (const gs of grad.matchAll(/<a:gs\b[^>]*\bpos="(\d+)"[^>]*>([\s\S]*?)<\/a:gs>/g)) {
    const color = resolveColor(parseColorRef(gs[2]), { theme });
    // A see-through stop as #RRGGBBAA (#1153).
    const a = Math.round(colorAlpha(gs[2]) * 255);
    if (color) stops.push({ color: a < 255 ? color + a.toString(16).padStart(2, "0") : color, pos: parseInt(gs[1]) / 1000 }); // pos = 1000ths of a percent
  }
  if (stops.length < 2) return undefined;
  stops.sort((a, b) => a.pos - b.pos); // PowerPoint does not always write them in order (#1188)
  // OOXML `<a:lin ang>` is 60000ths of a degree, clockwise from 3 o'clock (east). CSS gradient angle
  // is clockwise from 12 o'clock, so east(0°)→CSS 90deg ⇒ cssDeg = oxmlDeg + 90. Absent `<a:lin>`
  // (e.g. a path/radial gradient) → default to top→bottom (CSS 180deg).
  // 放射（<a:path path="circle">）: 停止 0 が中心（fillToRect の点）、100 が外周（図形の隅まで）→ CSS の
  // radial-gradient(circle farthest-corner at cx cy)。中心は fillToRect の l と (100%−r) の中点（t / b も同じ）。
  const path = grad.match(/<a:path\b[^>]*\bpath="circle"[^>]*>([\s\S]*?)<\/a:path>/);
  if (path) {
    const ftr = (k: string) => parseInt(path[1].match(new RegExp(`\\b${k}="(-?\\d+)"`))?.[1] ?? "0") / 1000; // a side left out is 0
    const cx = (ftr("l") + (100 - ftr("r"))) / 2;
    const cy = (ftr("t") + (100 - ftr("b"))) / 2;
    const css = `radial-gradient(circle farthest-corner at ${round(cx)}% ${round(cy)}%, ${mixedStops(stops).map((s) => `#${s.color} ${round(s.pos)}%`).join(", ")})`;
    return { css, first: stops[0].color.slice(0, 6) };
  }
  const angRaw = grad.match(/<a:lin\b[^>]*\bang="(-?\d+)"/)?.[1];
  const oxmlDeg = angRaw ? parseInt(angRaw) / 60000 : 90;
  const cssDeg = (((oxmlDeg + 90) % 360) + 360) % 360;
  const css = `linear-gradient(${round(cssDeg)}deg, ${mixedStops(stops).map((s) => `#${s.color} ${round(s.pos)}%`).join(", ")})`;
  return { css, first: stops[0].color.slice(0, 6) };
}

/** The `<p:bg>` picture fill of a layout/master as a `data:` URI, or undefined (not a blipFill bg). */
export async function backgroundImageSrc(
  xml: string, relMap: Map<string, string>, relDir: string, zip: JSZip,
): Promise<string | undefined> {
  const bg = xml.match(/<p:bg>[\s\S]*?<\/p:bg>/)?.[0];
  if (!bg || !/<a:blipFill\b/.test(bg)) return undefined;
  return resolveBlipFillSrc(bg, relMap, relDir, zip);
}

/** The `<p:bg>` gradient fill of a layout/master as a CSS `linear-gradient`, or undefined. */
export function backgroundGradientCss(xml: string, theme: Record<string, string>): string | undefined {
  const bg = xml.match(/<p:bg>[\s\S]*?<\/p:bg>/)?.[0];
  return bg ? gradFillCss(bg, theme)?.css : undefined;
}
