/**
 * svg-writer.ts — SVG backend for the shared diagram painter.
 *
 * Renders a DiagramSpec to an SVG string using the SAME geometry + draw
 * orchestration as the PPTX exporter (diagram-painter.ts → paintDiagram).
 * This is what the live preview uses, so preview == PPTX by construction.
 *
 * Coordinates from the painter are in inches; we scale to px for the SVG
 * viewBox. Font/stroke sizes are in points (pt → px at 96dpi = ×4/3).
 */

import type { DiagramSpec, ShapeType } from "./schema";
import { SLIDE_W, SLIDE_H, type ConnectionPoint } from "./layout-engine";
import { cjkFontFamily } from "./font-stack";
import { boldFace } from "./real-bold";
import { resolveDiagramFace, withFontRefs, type DiagramFonts } from "./diagram-fonts";
import { DEFAULT_THEME } from "./theme";
import {
  paintDiagram,
  type DrawTarget,
  type Box,
  type LineSpec,
  type TextRun,
  type TextOpts,
  type EdgeLineOpts,
  type PaintOptions,
} from "./diagram-painter";
import { shrinkScale, wrapToWidth } from "./draw-target";
import type { PathSeg } from "./svg-path-geom";
import { DASH_PATTERN, withHeads, type PathOpts } from "./path-line";
import type { ImageOpts } from "./draw-target";

// Re-export so existing consumers/tests keep their import path (moved to draw-target in #228).
export { wrapToWidth } from "./draw-target";

const SCALE = 96; // px per inch

/** #857: a line's styled parts as nested <tspan>s (inherit size/face from the line's tspan). */
function partsSvg(parts: NonNullable<TextRun["parts"]>): string {
  return parts.map((p) => {
    const a = `${p.bold !== undefined ? ` font-weight="${p.bold ? "700" : "400"}"` : ""}${p.italic ? ` font-style="italic"` : ""}${p.color ? ` fill="${col(p.color)}"` : ""}`;
    return a ? `<tspan${a}>${esc(p.text)}</tspan>` : esc(p.text);
  }).join("");
}
const PT = 96 / 72; // pt → px

function px(inches: number): number {
  return Math.round(inches * SCALE * 100) / 100;
}

function col(c: string): string {
  // esc() too: colors come from untrusted deck data and land in style="…" / fill="…"
  // attributes — a value like `red" onmouseover=…` would otherwise break out.
  return esc(c.startsWith("#") ? c : `#${c}`);
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;"); // also escape ' so a value in a future single-quoted attr can't break out (ADR-0016 F4)
}

class SvgDrawTarget implements DrawTarget {
  private parts: string[] = [];
  private bg = "#0A0E27";
  private drawBg: boolean;
  // Stack of part-array indices marking where each open group started.
  private groupStarts: number[] = [];

  // #605: the template's diagram fonts — resolves the painter's +mj-lt/+mn-lt references (diagram-fonts.ts).
  private fonts: DiagramFonts | undefined;
  constructor(transparent = false, fonts?: DiagramFonts) {
    this.drawBg = !transparent;
    this.fonts = fonts;
  }

  background(color: string): void {
    this.bg = col(color);
  }

  beginGroup(): void {
    this.groupStarts.push(this.parts.length);
  }
  endGroup(): void {
    const start = this.groupStarts.pop();
    if (start === undefined) return;
    const kids = this.parts.splice(start);
    if (kids.length) this.parts.push(`<g>${kids.join("")}</g>`);
  }

  shape(
    kind: ShapeType,
    box: Box,
    opts: { fill: string | null; line?: LineSpec; rectRadius?: number; opacity?: number },
  ): void {
    const x = px(box.x);
    const y = px(box.y);
    const w = px(box.w);
    const h = px(box.h);
    const fill = opts.fill === null ? "none" : col(opts.fill);

    let stroke = "";
    if (opts.line && opts.line.width > 0 && opts.line.color !== undefined) {
      const sw = Math.max(opts.line.width * PT, 0.5);
      stroke = ` stroke="${col(opts.line.color)}" stroke-width="${sw}"`;
      if (opts.line.dash) stroke += ` stroke-dasharray="6,4"`;
    }
    if (opts.opacity !== undefined) stroke += ` fill-opacity="${opts.opacity}"`;

    this.parts.push(this.shapeEl(kind, x, y, w, h, fill, stroke, opts.rectRadius));
  }

  private shapeEl(
    kind: ShapeType,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    stroke: string,
    rectRadius?: number,
  ): string {
    const cx = x + w / 2;
    const cy = y + h / 2;
    switch (kind) {
      case "diamond":
        return `<polygon points="${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}" fill="${fill}"${stroke}/>`;
      case "circle":
      case "oval":
        return `<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" fill="${fill}"${stroke}/>`;
      case "hexagon": {
        const inset = Math.min(w * 0.25, h * 0.5);
        const pts = `${x + inset},${y} ${x + w - inset},${y} ${x + w},${cy} ${x + w - inset},${y + h} ${x + inset},${y + h} ${x},${cy}`;
        return `<polygon points="${pts}" fill="${fill}"${stroke}/>`;
      }
      case "rounded_rect": {
        const rx = rectRadius !== undefined ? px(rectRadius) : Math.min(w, h) * 0.18;
        return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" ry="${rx}" fill="${fill}"${stroke}/>`;
      }
      case "stadium": {
        // pill: start/end terminal node — fully rounded ends
        const r = h / 2;
        return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ry="${r}" fill="${fill}"${stroke}/>`;
      }
      case "parallelogram": {
        const skew = Math.min(w * 0.25, h * 0.6);
        const pts = `${x + skew},${y} ${x + w},${y} ${x + w - skew},${y + h} ${x},${y + h}`;
        return `<polygon points="${pts}" fill="${fill}"${stroke}/>`;
      }
      case "subroutine": {
        // rect + two inset vertical bars (predefined-process notation)
        const inset = Math.min(8, w * 0.08);
        const barColor = "rgba(255,255,255,0.35)";
        const rect = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${stroke}/>`;
        const l1 = `<line x1="${x + inset}" y1="${y}" x2="${x + inset}" y2="${y + h}" stroke="${barColor}" stroke-width="1.5"/>`;
        const l2 = `<line x1="${x + w - inset}" y1="${y}" x2="${x + w - inset}" y2="${y + h}" stroke="${barColor}" stroke-width="1.5"/>`;
        return rect + l1 + l2;
      }
      case "cylinder": {
        // database cylinder: rounded top/bottom body + a seam curve for the "lid"
        const ry = Math.min(h * 0.18, w * 0.25);
        const rx = w / 2;
        const top = y + ry;
        const bottom = y + h - ry;
        const body =
          `<path d="M ${x} ${top} A ${rx} ${ry} 0 0 1 ${x + w} ${top} L ${x + w} ${bottom} ` +
          `A ${rx} ${ry} 0 0 1 ${x} ${bottom} Z" fill="${fill}"${stroke}/>`;
        const seam =
          `<path d="M ${x} ${top} A ${rx} ${ry} 0 0 0 ${x + w} ${top}" fill="none" ` +
          `stroke="rgba(255,255,255,0.35)" stroke-width="1"/>`;
        return body + seam;
      }
      default: {
        const rx = rectRadius !== undefined ? px(rectRadius) : 0;
        const r = rx ? ` rx="${rx}" ry="${rx}"` : "";
        return `<rect x="${x}" y="${y}" width="${w}" height="${h}"${r} fill="${fill}"${stroke}/>`;
      }
    }
  }

  line(from: ConnectionPoint, to: ConnectionPoint, opts: EdgeLineOpts): void {
    const x1 = px(from.x);
    const y1 = px(from.y);
    const x2 = px(to.x);
    const y2 = px(to.y);
    const c = col(opts.color);
    const sw = Math.max(opts.width * PT, 0.5);
    const dash = opts.dash ? ` stroke-dasharray="6,4"` : "";
    this.parts.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${sw}"${dash} stroke-linecap="round"/>`,
    );

    if (opts.arrow) {
      // Manual arrowhead (robust across WebKit/Chromium — no marker support needed)
      let dx = x2 - x1;
      let dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const s = opts.bigArrow ? 13 : 9;
      const p1x = x2 - dx * s - dy * s * 0.5;
      const p1y = y2 - dy * s + dx * s * 0.5;
      const p2x = x2 - dx * s + dy * s * 0.5;
      const p2y = y2 - dy * s - dx * s * 0.5;
      if (opts.openArrow) {
        // Open (line) arrowhead — two strokes forming a ">" (async messages).
        const sw2 = Math.max(opts.width * PT, 1);
        this.parts.push(
          `<polyline points="${p1x.toFixed(1)},${p1y.toFixed(1)} ${x2},${y2} ${p2x.toFixed(1)},${p2y.toFixed(1)}" ` +
            `fill="none" stroke="${c}" stroke-width="${sw2}" stroke-linecap="round" stroke-linejoin="round"/>`,
        );
      } else {
        this.parts.push(
          `<polygon points="${x2},${y2} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" fill="${c}"/>`,
        );
      }
    }
  }

  /**
   * Native SVG <text>/<tspan> — survives <canvas> rasterization and WebKitGTK/headless
   * print-to-PDF (both drop <foreignObject>). Each TextRun is one pre-split line
   * (draw-target.ts), dy-stacked; opts.wrap labels are soft-wrapped via wrapToWidth so
   * they don't overflow where the old <div> used to wrap. Preview + HTML export share
   * this one output, so they stay WYSIWYG-identical and both print robustly.
   */
  text(lines: TextRun[], box: Box, opts: TextOpts): void {
    if (lines.length === 0) return;
    const { bullet, ...rest } = opts;
    if (bullet) { // a list line: its mark at the left edge, its text standing in
      this.text([{ ...lines[0], text: bullet.mark, parts: undefined }], { ...box, w: bullet.indent }, rest);
      box = { ...box, x: box.x + bullet.indent, w: box.w - bullet.indent };
    }
    const x = px(box.x);
    const y = px(box.y);
    const w = px(box.w);
    const h = px(box.h);
    const pad = opts.lineHeight !== undefined ? 0 : 1; // matches the old foreignObject padding:1px (#824: exact boxes have none)
    const LH = opts.lineHeight ?? 1.15; // line-height (PPTX-parity metric)
    // baseline below line top; absorbs the half-leading the old flex box added (#824: half-leading of the exact pitch + ascent)
    const ASCENT = opts.lineHeight !== undefined ? (opts.lineHeight - 1) / 2 + 0.88 : 0.875;

    const anchor = opts.align === "left" ? "start" : opts.align === "right" ? "end" : "middle";
    const tx = opts.align === "left" ? x + pad : opts.align === "right" ? x + w - pad : x + w / 2;
    const maxW = Math.max(w - 2 * pad, 1);

    // Expand runs into visual lines (soft-wrap only when opts.wrap is set), keeping each
    // run's font size/weight/color/family so a bold label over a plain sublabel stays styled.
    // Drop empty pieces so a blank run doesn't consume a phantom line and mis-centre the block.
    const vlines: Array<{ text: string; fs: number; weight: string; fill: string; face: string; parts?: TextRun["parts"]; before?: number }> = [];
    for (const r of lines) {
      const fs = Math.round(r.fontSize * PT * 10) / 10;
      const weight = r.bold ? "700" : "400";
      const fill = col(r.color);
      const { latin, ea } = resolveDiagramFace(r.fontFace, this.fonts);
      const face = esc(r.bold ? cjkFontFamily(boldFace(latin), ea && boldFace(ea)) : cjkFontFamily(latin, ea));
      const pieces = opts.wrap ? wrapToWidth(r.text, maxW, fs) : [r.text];
      for (const p of pieces) if (p !== "") vlines.push({ text: p, fs, weight, fill, face, ...(r.parts && pieces.length === 1 ? { parts: r.parts } : {}), ...(r.before && p === pieces[0] ? { before: r.before * PT } : {}) });
    }
    if (vlines.length === 0) return;

    // Shrink-to-fit width (honours opts.shrink; mirrors PowerPoint fit:"shrink"). SVG <text> has
    // no overflow:hidden, so without this a too-long label would spill over neighbours — the old
    // foreignObject clipped it. Scale every line's font size by the widest line's overflow ratio.
    if (opts.shrink) {
      const s = shrinkScale(vlines, maxW); // shared with the PPTX writer's pre-shrink (#228, R8)
      if (s < 1) for (const l of vlines) l.fs = Math.round(l.fs * s * 100) / 100;
    }

    const lineHs = vlines.map((l) => l.fs * LH);
    const gaps = vlines.reduce((a, l) => a + (l.before ?? 0), 0);
    const blockH = lineHs.reduce((a, b) => a + b, 0) + gaps;
    let cursor = opts.valign === "top" ? y + pad : y + (h - blockH) / 2; // centre the block for middle

    const tspans = vlines
      .map((l, i) => {
        cursor += l.before ?? 0;
        const baseline = Math.round((cursor + l.fs * ASCENT) * 100) / 100;
        cursor += lineHs[i];
        return (
          `<tspan x="${tx}" y="${baseline}" font-size="${l.fs}px" font-weight="${l.weight}" ` +
          `fill="${l.fill}" font-family="${l.face}">${l.parts ? partsSvg(l.parts) : esc(l.text)}</tspan>`
        );
      })
      .join("");

    this.parts.push(`<text text-anchor="${anchor}">${tspans}</text>`);
  }

  wedge(
    cx: number, cy: number, r: number, startDeg: number, endDeg: number,
    opts: { fill: string; line?: LineSpec },
  ): void {
    const rad = (d: number) => (d * Math.PI) / 180;
    const x1 = px(cx + r * Math.cos(rad(startDeg)));
    const y1 = px(cy + r * Math.sin(rad(startDeg)));
    const x2 = px(cx + r * Math.cos(rad(endDeg)));
    const y2 = px(cy + r * Math.sin(rad(endDeg)));
    const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0; // sweep=1 = clockwise (matches PPTX)
    let stroke = "";
    if (opts.line && opts.line.width > 0 && opts.line.color !== undefined) {
      stroke = ` stroke="${col(opts.line.color)}" stroke-width="${Math.max(opts.line.width * PT, 0.5)}"`;
    }
    this.parts.push(
      `<path d="M ${px(cx)} ${px(cy)} L ${x1} ${y1} A ${px(r)} ${px(r)} 0 ${largeArc} 1 ${x2} ${y2} Z" ` +
        `fill="${col(opts.fill)}"${stroke}/>`,
    );
  }

  path(segs: PathSeg[], opts: PathOpts): void {
    const f = (v: number) => px(v);
    const line = opts.line && opts.line.width > 0 && opts.line.color !== undefined ? opts.line : undefined;
    const drawn = line ? withHeads(segs, line) : { segs, heads: [] };
    const d = drawn.segs.map((g) => (g.op === "Z" ? "Z" : g.op === "C" ? `C${f(g.x1)} ${f(g.y1)} ${f(g.x2)} ${f(g.y2)} ${f(g.x)} ${f(g.y)}` : `${g.op}${f(g.x)} ${f(g.y)}`)).join("");
    const see = (name: string, v: number | undefined) => (v !== undefined && v < 1 ? ` ${name}="${v}"` : "");
    let stroke = "";
    if (line) {
      const sw = Math.max(line.width * PT, 0.5);
      stroke = ` stroke="${col(line.color!)}" stroke-width="${sw}"${see("stroke-opacity", line.opacity)}`;
      if (line.preset) stroke += ` stroke-dasharray="${DASH_PATTERN[line.preset].map((n) => Math.round(n * sw * 100) / 100).join(" ")}"`;
      if (opts.round) stroke += ` stroke-linecap="round" stroke-linejoin="round"`;
    }
    if (d) this.parts.push(`<path d="${d}" fill="${opts.fill === null ? "none" : col(opts.fill)}"${see("fill-opacity", opts.fill === null ? undefined : opts.fillOpacity)}${stroke}/>`);
    for (const h of drawn.heads) {
      const paint = `fill="${col(line!.color!)}"${see("fill-opacity", line!.opacity)}`;
      this.parts.push(h.kind === "oval"
        ? `<circle cx="${f(h.at.x)}" cy="${f(h.at.y)}" r="${f(h.r)}" ${paint}/>`
        : `<polygon points="${h.points.map((p) => `${f(p.x)},${f(p.y)}`).join(" ")}" ${paint}/>`);
    }
  }

  /** #856: `<image>` (cover = slice, else the box is already letterboxed), clipped for roundRect/ellipse. The
   *  clip id is derived from its geometry, so it is deterministic and identical boxes share an identical clip. */
  image(src: string, box: Box, opts: ImageOpts): void {
    const x = px(box.x), y = px(box.y), w = px(box.w), h = px(box.h);
    let clip = "";
    if (opts.geom === "ellipse" || (opts.geom === "roundRect" && opts.radius)) {
      const id = `lbclip-${opts.geom}-${x}-${y}-${w}-${h}-${px(opts.radius ?? 0)}`.replace(/\./g, "_");
      const shape = opts.geom === "ellipse"
        ? `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}"/>`
        : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${px(opts.radius!)}"/>`;
      this.parts.push(`<clipPath id="${id}">${shape}</clipPath>`);
      clip = ` clip-path="url(#${id})"`;
    }
    const par = opts.srcRect ? "xMidYMid slice" : "none";
    this.parts.push(`<image href="${esc(src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${par}"${clip}/>`);
  }

  toSvg(): string {
    const W = px(SLIDE_W);
    const H = px(SLIDE_H);
    const bgRect = this.drawBg ? `<rect x="0" y="0" width="${W}" height="${H}" fill="${this.bg}"/>` : "";
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" ` +
      `width="100%" height="100%" preserveAspectRatio="xMidYMid meet">` +
      bgRect +
      this.parts.join("") +
      `</svg>`
    );
  }
}

export interface SvgRenderOptions extends PaintOptions {
  /**
   * Skip the slide-background rect. The PPTX export overlays only the diagram
   * SHAPES (its background is never extracted), so the preview overlay must be
   * transparent to match what actually lands in the slide.
   */
  transparent?: boolean;
  /** The template's diagram typefaces (#605, diagramFontsFor) — the SAME rule the PPTX export uses (R8).
   *  Omitted → the theme's own names (Midnight's Georgia / Calibri), as before. */
  fonts?: DiagramFonts;
}

/** Run ANY draw commands into a transparent full-slide SVG (preview) — the SVG twin of
 *  pptx-writer.paintToShapeXml, used for the group-cell overlay (#400/#401) and the figure marks (#858).
 *  `fonts` resolves +mj-lt/+mn-lt references the way the export does (diagram-fonts). */
export function renderPaintToSvg(paint: (target: DrawTarget) => void, fonts?: DiagramFonts): string {
  const target = new SvgDrawTarget(true, fonts);
  paint(target);
  return target.toSvg();
}

/** Render a DiagramSpec to an SVG string (preview), matching the PPTX export. */
export function renderDiagramToSvg(spec: DiagramSpec, options: SvgRenderOptions = {}): string {
  const target = new SvgDrawTarget(options.transparent, options.fonts);
  paintDiagram(target, spec, options.fonts ? { ...options, theme: withFontRefs(options.theme ?? DEFAULT_THEME) } : options);
  return target.toSvg();
}
