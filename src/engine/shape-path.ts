/**
 * shape-path.ts — the outline of a template's freeforms and of the presets that no box or polygon can draw, as an SVG
 * path (pure, R2). Split out of template-loader.ts (#1163).
 */
import { arcToSvg } from "./ooxml-geom";
import { guidesIn, guideValues } from "./ooxml-guides";

/** `path` is drawn in `viewBox`, which is stretched to the shape's box. */
export interface ShapePath { path: string; viewBox: string }
type Ext = { cx: number; cy: number };

const round = (n: number): number => Math.round(n * 100) / 100;

/** A shape's <a:custGeom>, or undefined. A path that states no size of its own is written in the shape's (EMU). The pen
 *  position is tracked as a number, so that an arcTo, which starts from it, becomes an absolute SVG "A …". */
export function customPath(spPr: string, ext: Ext): ShapePath | undefined {
  const geom = spPr.match(/<a:custGeom>[\s\S]*?<\/a:custGeom>/)?.[0];
  const paths = [...(geom?.matchAll(/<a:path\b([^>]*)>([\s\S]*?)<\/a:path>/g) ?? [])];
  if (!geom || !paths.length) return undefined;
  const size = (k: string) => Number(paths[0][1].match(new RegExp(`\\b${k}="(\\d+)"`))?.[1] ?? 0);
  const w = size("w") || ext.cx, h = size("h") || ext.cy;
  if (!w || !h) return undefined;
  const at = guideValues(guidesIn(geom), ext.cx, ext.cy);
  const pts = (s: string) => [...s.matchAll(/<a:pt x="([^"]+)" y="([^"]+)"\s*\/>/g)].map((m) => ({ x: round(at(m[1])), y: round(at(m[2])) }));
  let d = "";
  let cur: { x: number; y: number } | null = null;
  for (const cmd of paths[0][2].match(/<a:(moveTo|lnTo|cubicBezTo|quadBezTo|arcTo|close)\b[^>]*(?:\/>|>[\s\S]*?<\/a:\1>)/g) || []) {
    const type = cmd.match(/<a:(\w+)/)?.[1];
    const p = pts(cmd);
    if (type === "moveTo" && p[0]) { d += `M${p[0].x} ${p[0].y} `; cur = p[0]; }
    else if (type === "lnTo" && p[0]) { d += `L${p[0].x} ${p[0].y} `; cur = p[0]; }
    else if (type === "cubicBezTo" && p.length >= 3) { d += `C${p[0].x} ${p[0].y} ${p[1].x} ${p[1].y} ${p[2].x} ${p[2].y} `; cur = p[2]; }
    else if (type === "quadBezTo" && p.length >= 2) { d += `Q${p[0].x} ${p[0].y} ${p[1].x} ${p[1].y} `; cur = p[1]; }
    else if (type === "arcTo" && cur) {
      const n = (a: string) => at(cmd.match(new RegExp(`\\b${a}="([^"]+)"`))?.[1] ?? "0");
      const arc = arcToSvg(cur, n("wR"), n("hR"), n("stAng"), n("swAng"));
      d += arc.seg; cur = arc.end;
    } else if (type === "close") d += "Z ";
  }
  return d.trim() ? { path: d.trim(), viewBox: `0 0 ${w} ${h}` } : undefined;
}

const presetOf = (spPr: string): { prst?: string; adj: (name: string, otherwise: number) => number } => {
  const geom = spPr.match(/<a:prstGeom\b(?:[^>]*\/>|[\s\S]*?<\/a:prstGeom>)/)?.[0] ?? "";
  const given = new Map(guidesIn(geom).map(([k, f]) => [k, Number(f.replace(/^val\s+/, ""))]));
  return { prst: geom.match(/\bprst="(\w+)"/)?.[1], adj: (name, otherwise) => given.get(name) ?? otherwise };
};

/** The presets with a hole, and the open arc. The inner outline runs the other way round, which leaves it unfilled. */
export function presetPath(spPr: string, { cx: w, cy: h }: Ext): ShapePath | undefined {
  const { prst, adj } = presetOf(spPr);
  if (!w || !h) return undefined;
  const viewBox = `0 0 ${w} ${h}`, ss = Math.min(w, h);
  if (prst === "frame") {
    const t = round((ss * Math.max(0, Math.min(50000, adj("adj1", 12500)))) / 100000);
    return { path: `M0 0 L${w} 0 L${w} ${h} L0 ${h} Z M${t} ${t} L${t} ${h - t} L${w - t} ${h - t} L${w - t} ${t} Z`, viewBox };
  }
  if (prst === "donut") {
    const t = (ss * Math.max(0, Math.min(50000, adj("adj", 25000)))) / 100000;
    const ring = (rx: number, ry: number, sweep: 0 | 1) =>
      `M${round(w / 2 - rx)} ${round(h / 2)} A${round(rx)} ${round(ry)} 0 0 ${sweep} ${round(w / 2 + rx)} ${round(h / 2)} A${round(rx)} ${round(ry)} 0 0 ${sweep} ${round(w / 2 - rx)} ${round(h / 2)} Z`;
    return { path: `${ring(w / 2, h / 2, 1)} ${ring(w / 2 - t, h / 2 - t, 0)}`, viewBox };
  }
  if (prst === "arc") {
    const from = adj("adj1", 16200000), to = adj("adj2", 0);
    const sweep = to - from + (to < from ? 21600000 : 0);
    // The angles are the ones seen on the page; on a stretched circle the drawn point's own angle differs.
    const seen = (a: number) => Math.atan2(w * Math.sin((a * Math.PI) / 10800000), h * Math.cos((a * Math.PI) / 10800000));
    const p = (a: number) => `${round(w / 2 + (w / 2) * Math.cos(seen(a)))} ${round(h / 2 + (h / 2) * Math.sin(seen(a)))}`;
    return { path: `M${p(from)} A${w / 2} ${h / 2} 0 ${sweep > 10800000 ? 1 : 0} 1 ${p(to)}`, viewBox };
  }
  return undefined;
}

/** The radii (top-left, top-right, bottom-right, bottom-left; same unit as `w`) of a box with only some corners rounded. */
export function cornerRadii(spPr: string, w: number, h: number): [number, number, number, number] | undefined {
  const { prst, adj } = presetOf(spPr);
  const r = (name: string, otherwise: number) => (Math.min(w, h) * Math.max(0, Math.min(50000, adj(name, otherwise)))) / 100000;
  if (prst === "round1Rect") return [0, r("adj", 16667), 0, 0];
  if (prst === "round2SameRect") return [r("adj1", 16667), r("adj1", 16667), r("adj2", 0), r("adj2", 0)];
  if (prst === "round2DiagRect") return [r("adj1", 16667), r("adj2", 0), r("adj1", 16667), r("adj2", 0)];
  return undefined;
}

/** `p` in a box of `w`×`h`: what CSS clip-path: path() needs, which has no viewBox of its own. */
export function scaledPath(p: ShapePath, w: number, h: number): string {
  const [, , vw, vh] = p.viewBox.split(" ").map(Number);
  const sx = w / vw, sy = h / vh;
  return p.path.replace(/([MLCQAZ])([^MLCQAZ]*)/g, (_, cmd: string, args: string) => {
    const n = args.trim() ? args.trim().split(/\s+/).map(Number) : [];
    // An arc is "rx ry turn large sweep x y": the turn is always 0 here, and the two flags are not lengths.
    const scaled = cmd === "A" ? [n[0] * sx, n[1] * sy, n[2], n[3], n[4], n[5] * sx, n[6] * sy] : n.map((v, i) => v * (i % 2 ? sy : sx));
    return `${cmd}${scaled.map(round).join(" ")} `;
  }).trim();
}
