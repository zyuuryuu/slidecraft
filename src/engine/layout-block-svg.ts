/**
 * layout-block-svg.ts — a ```layout block's `<svg>` drawing: viewBox → inches, texts measured and placed, the checks
 * a writer who cannot see the slide needs, and the paint. The preview, the export and the diagnostics all read the
 * SvgDrawing made here (R8). Pure (R2).
 */
import { estTextWidth, type Box, type DrawTarget, type TextRun } from "./draw-target";
import { MINOR_FONT_REF, type DiagramFonts } from "./diagram-fonts";
import type { ColorRef } from "./layout-block-color";
import { HUG_SLACK, LAYOUT_LH, LAYOUT_MIN_PT, READABLE_PT, STEP_SCALE } from "./layout-block-flex";
import { isSvgText, type MediaNode, type SvgShape } from "./layout-block-media";
import type { LIssue, TextPart } from "./layout-block-parse";
import type { SvgLine, SvgText } from "./layout-block-svg-text";
import { dashPreset, insideRings, ringsOf, type NativeShape, type Pt } from "./path-line";
import { scaleSegs, svgNodeToSegs, type PathSeg } from "./svg-path-geom";
import { faceAdvance } from "./text-measure";

export interface SvgTextLine {
  text: string;
  parts: TextPart[];
  pt: number;
  bold: boolean;
  /** Unset = the template's text colour, or the background's where that reads better (inkDrawing decides). */
  color?: ColorRef;
  /** Space above it (pt) on top of the line pitch. */
  before: number;
  /** The characters themselves (inches), without the pitch around them. */
  glyphs: Box;
}
export type SvgPiece =
  | { k: "shape"; shape: SvgShape; segs: PathSeg[]; native: NativeShape; rings: Pt[][]; closed: boolean }
  /** One text box: consecutive lines on the same anchor. `of` = the `<text>` it belongs to. */
  | { k: "text"; of: SvgText; box: Box; lineHeight: number; lines: SvgTextLine[] };
export interface SvgDrawing { scale: number; pieces: SvgPiece[] }

const ALIGN = { start: "left", middle: "center", end: "right" } as const;
/** Baseline below the line's top at a pitch of `lh`, in font sizes (the draw targets' metric). */
const ascent = (lh: number) => (lh - 1) / 2 + 0.88;
/** The capital / kana band above the baseline, in font sizes. */
const [GLYPH_TOP, GLYPH_BOTTOM] = [0.78, 0.06];
/** Lines are never set tighter than this, whatever `dy` says. */
const MIN_LH = 0.9;

function widthOf(line: SvgLine, pt: number, fonts: DiagramFonts | undefined): { real: number; safe: number } {
  let real = 0, est = 0;
  for (const p of line.parts) {
    const em = faceAdvance(fonts?.body, p.bold ?? line.bold);
    const guess = estTextWidth(p.text, pt);
    real += em ? [...p.text].reduce((a, c) => a + em(c) * pt, 0) : guess;
    est += guess;
  }
  return { real: real / 72, safe: Math.max(real * HUG_SLACK, est) / 72 };
}

interface Placed { line: SvgLine; pt: number; x: number; base: number; w: { real: number; safe: number } }

function placeText(t: SvgText, scale: number, ox: number, oy: number, basePt: number, fonts: DiagramFonts | undefined): SvgPiece[] {
  let x = 0, y = 0;
  const placed: Placed[] = [];
  for (const line of t.lines) {
    const pt = typeof line.size === "number" ? line.size * scale * 72 : basePt * STEP_SCALE[line.size];
    if (line.x !== undefined) x = ox + line.x * scale;
    if (line.y !== undefined) y = oy + line.y * scale;
    if (line.dy) y += line.dy.em ? (line.dy.v * pt) / 72 : line.dy.v * scale;
    if (line.parts.length === 0) continue;
    const drop = t.baseline === "middle" ? 0.36 : t.baseline === "hanging" ? GLYPH_TOP : 0;
    placed.push({ line, pt, x, base: y + (drop * pt) / 72, w: widthOf(line, pt, fonts) });
  }
  const groups: Placed[][] = [];
  for (const p of placed) {
    const last = groups[groups.length - 1]?.slice(-1)[0];
    if (last && Math.abs(last.x - p.x) < 1e-6 && p.base > last.base) groups[groups.length - 1].push(p);
    else groups.push([p]);
  }
  return groups.map((g): SvgPiece => {
    // The pitch that puts every baseline where it is written: the usual one with space above, or a tighter one.
    const step = (i: number) => (g[i].base - g[i - 1].base) * 72;
    const pitches = g.slice(1).map((p, k) => (step(k + 1) - 0.38 * (p.pt - g[k].pt)) / ((p.pt + g[k].pt) / 2));
    const lh = Math.max(MIN_LH, Math.min(LAYOUT_LH, ...pitches));
    const w = Math.max(...g.map((p) => p.w.safe));
    const left = (at: number, width: number) => (t.anchor === "middle" ? at - width / 2 : t.anchor === "end" ? at - width : at);
    const lines = g.map((p, i): SvgTextLine => {
      const natural = i === 0 ? 0 : (lh * (g[i - 1].pt + p.pt)) / 2 + 0.38 * (p.pt - g[i - 1].pt);
      const f = p.pt / 72;
      return {
        text: p.line.parts.map((q) => q.text).join(""), parts: p.line.parts, pt: p.pt, bold: p.line.bold, color: p.line.fill,
        before: i === 0 ? 0 : Math.max(0, Math.round((step(i) - natural) * 100) / 100),
        glyphs: { x: left(p.x, p.w.real), y: p.base - GLYPH_TOP * f, w: p.w.real, h: (GLYPH_TOP + GLYPH_BOTTOM) * f },
      };
    });
    const h = lines.reduce((a, l) => a + l.pt * lh + l.before, 0) / 72;
    return { k: "text", of: t, lineHeight: lh, lines, box: { x: left(g[0].x, w), y: g[0].base - (g[0].pt / 72) * ascent(lh), w, h } };
  });
}

/** The preset PowerPoint has for an SVG element. */
function nativeOf(shape: SvgShape, scale: number): NativeShape {
  const [tag, at] = shape.node;
  if (tag === "circle" || tag === "ellipse") return { geom: "ellipse" };
  if (tag === "line") return { geom: "line" };
  if (tag !== "rect") return { geom: "custom" };
  const r = Math.min(Number(at.rx ?? at.ry ?? 0), Number(at.width) / 2, Number(at.height) / 2) * scale;
  return r > 0 ? { geom: "roundRect", radius: r } : { geom: "rect" };
}

/** The viewBox fitted into the box (meet, centred). */
export function layoutSvg(node: MediaNode & { t: "svg" }, box: Box, basePt: number, fonts?: DiagramFonts): SvgDrawing {
  const [vx, vy, vw, vh] = node.vb;
  const scale = Math.min(box.w / vw, box.h / vh);
  const ox = box.x + (box.w - vw * scale) / 2 - vx * scale, oy = box.y + (box.h - vh * scale) / 2 - vy * scale;
  const pieces = node.shapes.flatMap((s): SvgPiece[] => {
    if (isSvgText(s)) return placeText(s, scale, ox, oy, basePt, fonts);
    const segs = scaleSegs(svgNodeToSegs(s.node), scale, ox, oy);
    return [{ k: "shape", shape: s, segs, native: nativeOf(s, scale), rings: ringsOf(segs), closed: segs.some((g) => g.op === "Z") }];
  });
  return { scale, pieces };
}

export interface InkCtx {
  /** The hex a colour is drawn in (no "#"); unknown theme slots are reported by it. */
  hexOf: (c: ColorRef | undefined, fallback: ColorRef) => string;
  contrast: (a: string, b: string) => number;
  /** The colour behind the drawing. */
  bg: string;
  checkContrast: boolean;
}
const TX1: ColorRef = { token: "tx1" }, BG1: ColorRef = { token: "bg1" }, ACCENT1: ColorRef = { token: "accent1" };

/** A line fainter than this against what is behind it cannot be seen (a 35% tint of an accent on white is about 1.7). */
const MIN_LINE_CONTRAST = 1.2;

/** `top` at `opacity` over `under`. */
function blend(top: string, under: string, opacity: number): string {
  return [0, 2, 4].map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * opacity + parseInt(under.slice(i, i + 2), 16) * (1 - opacity)).toString(16).padStart(2, "0")).join("").toUpperCase();
}
const seen = (p: SvgPiece & { k: "shape" }) => (p.shape.fill ? p.shape.fillOpacity ?? 1 : 0);
const centre = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
function boundsOf(p: SvgPiece & { k: "shape" }): Box {
  const pts = p.rings.flat();
  const x = Math.min(...pts.map((q) => q.x)), y = Math.min(...pts.map((q) => q.y));
  return { x, y, w: Math.max(...pts.map((q) => q.x)) - x, h: Math.max(...pts.map((q) => q.y)) - y };
}
const middle = (p: SvgPiece & { k: "shape" }): Pt => centre(boundsOf(p));
const short = (s: string) => (s.length > 20 ? `${s.slice(0, 20)}…` : s);

/** Choose the colour of texts that name none, and report what does not read: too small, out of the frame, out of the
 *  shape it stands in, over another text, under a shape, too close to its background. */
export function checkDrawing(d: SvgDrawing, frame: Box, ink: InkCtx): LIssue[] {
  const issues: LIssue[] = [];
  const add = (code: LIssue["code"], message: string, at?: string, weak = false) => issues.push({ code, message, ...(at ? { at } : {}), ...(weak ? { weak: true as const } : {}) });
  const out = (b: Box, tol = 0.03) => b.x < frame.x - tol || b.y < frame.y - tol || b.x + b.w > frame.x + frame.w + tol || b.y + b.h > frame.y + frame.h + tol;
  const placed: Array<{ line: SvgTextLine; of: SvgText }> = [];
  const shapes = (list: SvgPiece[]) => list.filter((q): q is SvgPiece & { k: "shape" } => q.k === "shape");
  const below = (at: number, c: Pt) => shapes(d.pieces.slice(0, at)).filter((q) => q.closed && insideRings(q.rings, c));
  /** The colour seen at a point under piece `at`. */
  const behind = (at: number, c: Pt) => below(at, c).reduce((acc, q) => (seen(q) > 0 ? blend(ink.hexOf(q.shape.fill!, ACCENT1), acc, seen(q)) : acc), ink.bg);
  d.pieces.forEach((p, at) => {
    if (p.k === "shape") {
      if (p.rings.length > 0 && out(boundsOf(p))) {
        add("overflow", `図形 <${p.shape.node[0]}> が <svg> の枠からはみ出しています。viewBox を広げるか、位置を直してください`);
      }
      // Reported (an unknown theme slot) even when no text stands on it.
      if (p.shape.fill) ink.hexOf(p.shape.fill, ACCENT1);
      if (!p.shape.stroke) return;
      const line = ink.hexOf(p.shape.stroke, TX1);
      if (p.shape.fill || !ink.checkContrast || p.shape.sw === 0) return;
      const ring = p.rings[0] ?? [], k = Math.floor((ring.length - 1) / 2);
      if (ring.length < 2) return;
      const bg = behind(at, { x: (ring[k].x + ring[k + 1].x) / 2, y: (ring[k].y + ring[k + 1].y) / 2 });
      if (ink.contrast(blend(line, bg, p.shape.strokeOpacity ?? 1), bg) < MIN_LINE_CONTRAST) add("contrast", `図形 <${p.shape.node[0]}> の線が背景とほぼ同じ色で、見えません。stroke の色を変えてください`);
      return;
    }
    for (const l of p.lines) {
      const name = `図の文字「${short(l.text)}」`;
      if (l.pt < LAYOUT_MIN_PT - 0.05) add("min-font", `${name}が小さすぎます（${l.pt.toFixed(1)}pt < ${LAYOUT_MIN_PT}pt）。font-size を大きくするか、図を大きくしてください`, short(l.text), l.pt >= READABLE_PT);
      if (out(l.glyphs)) add("overflow", `${name}が <svg> の枠からはみ出しています。短くするか、位置を直してください`);
      const c = centre(l.glyphs);
      const under = below(at, c);
      const home = under[under.length - 1];
      if (home && (seen(home) > 0 || home.shape.stroke)) {
        const g = l.glyphs, dx = g.w * 0.49;
        // A neighbour the text runs on into (two overlapping circles) holds it too; a panel under them both does not.
        const beside = shapes(d.pieces.slice(0, at)).filter((q) => q === home || (q.closed && seen(q) > 0 && !insideRings(q.rings, middle(home))));
        const corners = [-dx, dx].flatMap((x) => [g.y + g.h * 0.08, g.y + g.h * 0.92].map((y) => ({ x: c.x + x, y })));
        if (corners.some((k) => !beside.some((q) => insideRings(q.rings, k)))) add("overflow", `${name}が、置いた図形 <${home.shape.node[0]}> からはみ出しています。短くするか、行を分けるか、図形を大きくしてください`);
      }
      if (shapes(d.pieces.slice(at + 1)).some((q) => q.closed && seen(q) >= 0.5 && insideRings(q.rings, c))) add("overlap", `${name}が、後に書いた図形に隠れています。<text> を図形より後に書いてください`);
      for (const o of placed) {
        const a = o.line.glyphs, b = l.glyphs;
        const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (w > 0.02 && h > 0.1 * Math.min(a.h, b.h)) add("overlap", `${name}が「${short(o.line.text)}」と重なっています。位置を離してください`);
      }
      placed.push({ line: l, of: p.of });
      const bg = behind(at, c);
      const min = l.pt >= 18 || (l.pt >= 14 && l.bold) ? 3 : 4.5;
      const written = l.color !== undefined || l.parts.some((q) => q.color);
      if (!l.color) {
        const [tx, inv] = [TX1, BG1].map((t) => ink.contrast(ink.hexOf(t, TX1), bg));
        if (inv > tx && (tx < min || under.some((q) => seen(q) > 0))) l.color = BG1; // on a shape, the better of the two
      }
      if (!ink.checkContrast) continue;
      const inks = l.parts.map((q) => q.color ?? l.color);
      const worst = Math.min(...inks.map((t) => ink.contrast(ink.hexOf(t, TX1), bg)));
      if (worst < min) add("contrast", `${name}と背景のコントラストが低すぎます（${worst.toFixed(1)}:1）。${written ? "文字の fill を書かなければ、読める色になります" : "下の図形の色を、もっと薄くするか濃くしてください"}`, short(l.text), worst >= 3);
    }
  });
  return issues;
}

/** Paint through `colorOf` (the rendered hex, or a theme reference when exporting). One group for the drawing. */
export function paintDrawing(dt: DrawTarget, d: SvgDrawing, colorOf: (c: ColorRef | undefined, fallback: ColorRef) => string): void {
  if (!dt.path) return;
  if (d.pieces.length > 1) dt.beginGroup();
  for (const p of d.pieces) {
    if (p.k === "shape") {
      const { shape: s } = p;
      const width = s.sw * d.scale * 72;
      dt.path(p.segs, {
        fill: s.fill ? colorOf(s.fill, ACCENT1) : null, native: p.native, ...(s.fillOpacity !== undefined ? { fillOpacity: s.fillOpacity } : {}),
        line: s.stroke && s.sw > 0 ? {
          color: colorOf(s.stroke, TX1), width, ...(s.strokeOpacity !== undefined ? { opacity: s.strokeOpacity } : {}),
          ...(s.dash ? { preset: dashPreset(s.dash.map((v) => v / s.sw)) } : {}), ...(p.closed ? {} : { start: s.start, end: s.end }),
        } : undefined,
      });
      continue;
    }
    const runs = p.lines.map((l): TextRun => ({
      text: l.text, fontSize: l.pt, fontFace: MINOR_FONT_REF, color: colorOf(l.color, TX1), bold: l.bold, ...(l.before ? { before: l.before } : {}),
      ...(l.parts.length > 1 || l.parts[0]?.bold !== undefined || l.parts[0]?.color ? { parts: l.parts.map((q) => ({ text: q.text, bold: q.bold, color: q.color ? colorOf(q.color, l.color ?? TX1) : undefined })) } : {}),
    }));
    dt.text(runs, p.box, { align: ALIGN[p.of.anchor], valign: "top", lineHeight: p.lineHeight, tight: true });
  }
  if (d.pieces.length > 1) dt.endGroup();
}
