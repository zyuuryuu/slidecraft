/**
 * pptx-path.ts — a free-form outline as a PptxGenJS shape, and what PptxGenJS cannot write about it (preset shapes for
 * a drawing's circles and lines, line caps and joins, arrowhead sizes). Those travel in the shape's name and
 * `finishNativePaths` writes them into the XML. Pure (R2).
 */
import type PptxGenJS from "pptxgenjs";
import { headSize, type PathOpts } from "./path-line";
import { segsBounds, type PathSeg } from "./svg-path-geom";

const NAME = "SlideCraftPath";
const EMU = 914400;
const hexToRgb = (c: string) => c.replace("#", "");
const see = (opacity: number | undefined) => (opacity === undefined ? {} : { transparency: Math.round((1 - opacity) * 100) });

/** One `<a:custGeom>` per path; points are relative to the shape's frame (inches). */
export function pathShapeProps(segs: readonly PathSeg[], opts: PathOpts): PptxGenJS.ShapeProps {
  const b = segsBounds(segs);
  const x = b.minX, y = b.minY;
  const points = segs.map((g) =>
    g.op === "Z" ? { close: true as const }
      : g.op === "C" ? { x: g.x - x, y: g.y - y, curve: { type: "cubic" as const, x1: g.x1 - x, y1: g.y1 - y, x2: g.x2 - x, y2: g.y2 - y } }
        : { x: g.x - x, y: g.y - y, ...(g.op === "M" ? { moveTo: true } : {}) });
  const w = Math.max(b.maxX - x, 0.001), h = Math.max(b.maxY - y, 0.001);
  const props: Record<string, unknown> = {
    x, y, w, h, points,
    fill: opts.fill === null ? { type: "none" } : { color: hexToRgb(opts.fill), ...see(opts.fillOpacity) },
  };
  if (opts.line) props.line = { width: opts.line.width, ...(opts.line.color !== undefined ? { color: hexToRgb(opts.line.color) } : {}), ...see(opts.line.opacity) };
  if (opts.native) {
    const { geom, radius = 0 } = opts.native;
    const pts = segs.filter((g) => g.op !== "Z");
    const from = pts[0], to = pts[pts.length - 1];
    const l = opts.line;
    props.objectName = [NAME, geom, Math.min(50000, Math.round((radius / Math.min(w, h)) * 100000)),
      `${to.x < from.x ? "H" : ""}${to.y < from.y ? "V" : ""}`, l?.preset ?? "solid", l?.start ?? "none", l?.end ?? "none", headSize(l?.width ?? 1)].join("|");
  }
  return props as PptxGenJS.ShapeProps;
}

/** The names people see in PowerPoint's selection pane. */
const LABEL: Record<string, string> = { rect: "Rectangle", roundRect: "Rounded Rectangle", ellipse: "Oval", line: "Line", custom: "Freeform" };

/** Finish the shapes pathShapeProps named (see above). Everything else in `xml` stays as it is. */
export function finishNativePaths(xml: string): string {
  return xml.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<\/p:sp>/g, (sp) => {
    const m = sp.match(new RegExp(`name="${NAME}\\|([^"]*)"`));
    if (!m) return sp;
    const [geom, adj, flip, dash, start, end, size] = m[1].split("|");
    const head = (tag: string, type: string) => (type === "none" ? "" : `<a:${tag} type="${type}" w="${size}" len="${size}"/>`);
    let out = sp.replace(m[0], `name="${LABEL[geom]}"`)
      // CT_LineProperties order: fill, dash, join, headEnd, tailEnd.
      .replace(/<a:ln w="(\d+)">([\s\S]*?)<a:prstDash val="[^"]*"\/>[\s\S]*?<\/a:ln>/, (_l, w: string, fill: string) =>
        `<a:ln w="${w}" cap="flat">${fill}<a:prstDash val="${dash}"/><a:miter lim="800000"/>${head("headEnd", start)}${head("tailEnd", end)}</a:ln>`);
    if (geom === "custom") return out;
    const av = geom === "roundRect" ? `<a:avLst><a:gd name="adj" fmla="val ${adj}"/></a:avLst>` : "<a:avLst/>";
    out = out.replace(/<a:custGeom>[\s\S]*?<\/a:custGeom>/, `<a:prstGeom prst="${geom}">${av}</a:prstGeom>`);
    if (geom !== "line") return out;
    // A level or upright line has a side of exactly 0: PowerPoint draws anything else slightly slanted.
    const side = (v: string) => (Number(v) <= EMU * 0.001 + 1 ? "0" : v);
    return out.replace(/<a:xfrm>(<a:off [^>]*>)<a:ext cx="(\d+)" cy="(\d+)"\/>/, (_x, off: string, cx: string, cy: string) =>
      `<a:xfrm${flip.includes("H") ? ' flipH="1"' : ""}${flip.includes("V") ? ' flipV="1"' : ""}>${off}<a:ext cx="${side(cx)}" cy="${side(cy)}"/>`);
  });
}
