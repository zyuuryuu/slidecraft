/**
 * draw-target.ts — Backend-agnostic drawing abstraction for diagrams.
 *
 * The DrawTarget interface is implemented by each renderer backend
 * (PptxDrawTarget for PPTX, SvgDrawTarget for the preview). The shared painter
 * (diagram-painter.ts) issues these primitives, so every backend draws the
 * same thing — preview and PPTX cannot diverge. Coordinates are in inches.
 */

import { joinUnbreakable } from "./line-break-rules";
import type { DiagramSpec, ShapeType } from "./schema";
import type { ThemeConfig } from "./theme";
import type { ConnectionPoint } from "./layout-graph";
import { scaleSegs, type PathSeg } from "./svg-path-geom";
import type { PathOpts } from "./path-line";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LineSpec {
  /** Omitted → no stroke color emitted (e.g. zero-width filler line). */
  color?: string;
  width: number;
  /** Omitted → no dash attribute emitted at all (kept for byte-fidelity). */
  dash?: boolean;
}

export interface TextRun {
  text: string;
  fontSize: number;
  fontFace: string;
  color: string;
  bold: boolean;
  /** #857: the line as styled parts (their texts join to `text`); each part may override weight / colour and
   *  add italics. Honoured with TextOpts.lineHeight (layout blocks); absent everywhere else. */
  parts?: Array<{ text: string; bold?: boolean; italic?: boolean; color?: string }>;
  /** With TextOpts.lineHeight: extra space above this line (pt), a paragraph's "space before". */
  before?: number;
}

export interface TextOpts {
  /** Required (#931): left out, each target fell back to its own default (preview centre, PowerPoint left). */
  align: "left" | "center" | "right";
  valign?: "top" | "middle";
  shrink?: boolean;
  wrap?: boolean;
  /** #875: the box was measured from these lines — zero insets, and PowerPoint must not wrap them again. */
  tight?: boolean;
  /**
   * #824 spike (layout block): exact line pitch as a multiple of the font size, with zero text insets.
   * The SVG target stacks lines at this pitch with no side pad; the PPTX target writes the same pitch as
   * `<a:spcPts>` and margin 0 — so a box measured by the layout engine holds the same lines in both.
   * Absent → each target's historical metrics (every existing caller stays byte-identical).
   */
  lineHeight?: number;
  /**
   * #881 (with lineHeight): the runs are the estimated visual lines of ONE paragraph, and joins[i] is the
   * source text between line i and i+1 (a dropped break space, or ""). The SVG target draws the lines; the
   * PPTX target writes one paragraph (lines + joins) and lets PowerPoint wrap it, so editing reflows.
   */
  joins?: string[];
  /** The runs are the lines of ONE paragraph: the PPTX target writes a line break (Shift+Enter) between them, and
   *  PowerPoint does not wrap them again. */
  softLines?: boolean;
  /** (with joins) The lines are to end where they do: the PPTX target writes a line break (`<a:br/>`) at each. */
  forced?: boolean;
  /** (with lineHeight, one paragraph) A list line: its mark hangs left of the text, whose lines all start `indent`
   *  inches in. A real bullet / number in the PPTX, so the text still lines up after an edit. */
  bullet?: { mark: string; indent: number };
}

export interface EdgeLineOpts {
  color: string;
  width: number;
  arrow?: boolean;
  dash?: boolean;
  /** Open (line) arrowhead instead of a filled triangle — async sequence messages. */
  openArrow?: boolean;
  /** A larger arrowhead where the target can say so: the arrow is the message, not a connection. */
  bigArrow?: boolean;
}

export interface DrawTarget {
  background(color: string): void;
  /** Draw a filled shape. `fill: null` means no fill (transparent zone). */
  shape(
    kind: ShapeType,
    box: Box,
    /** `opacity` of the fill, 0 to 1. */
    opts: { fill: string | null; line?: LineSpec; rectRadius?: number; opacity?: number },
  ): void;
  line(from: ConnectionPoint, to: ConnectionPoint, opts: EdgeLineOpts): void;
  /** Each TextRun is one stacked line/paragraph inside the box. */
  text(lines: TextRun[], box: Box, opts: TextOpts): void;
  /**
   * Begin / end a logical sub-group. Every shape drawn between begin and end
   * forms one group (PPTX: a `<p:grpSp>`; SVG: a `<g>`). Nestable. This lets a
   * diagram export as ONE object whose nodes/edges/participants are individually
   * grabbable sub-groups, instead of dozens of disconnected loose shapes.
   */
  beginGroup(): void;
  endGroup(): void;
  /**
   * Draw a filled pie wedge: a slice of a circle centred at (cx,cy) with radius r,
   * sweeping from startDeg to endDeg (degrees, 0 = 3 o'clock, increasing clockwise).
   * For pie charts. Optional outline separates adjacent slices.
   */
  wedge(cx: number, cy: number, r: number, startDeg: number, endDeg: number, opts: { fill: string; line?: LineSpec }): void;
  /**
   * #824 spike: a free-form vector outline in absolute inches (M/L/C/Z, svg-path-geom). PPTX: one
   * `<a:custGeom>` shape; SVG: one `<path>`. `round` = round caps/joins (line icons). Optional so the
   * existing recorders need not implement it; a painter checks for it before use.
   */
  path?(segs: PathSeg[], opts: PathOpts): void;
  /**
   * #856: an embedded picture (a safe data:image URI) drawn in `box`. `srcRect` crops it (OOXML 1/1000 %,
   * visual-placement.fitImageInBox); `geom` clips it to a rounded rectangle (`radius`, inches) or an ellipse.
   */
  image?(src: string, box: Box, opts: ImageOpts): void;
}

export interface ImageOpts {
  srcRect?: { l: number; t: number; r: number; b: number };
  geom?: "rect" | "roundRect" | "ellipse";
  radius?: number;
  alt?: string;
}

/** The box a figure is drawn in, and what the slide's body text says about the size of its text. */
export interface FigureBox extends Box {
  textPt?: number;
  /** Set when the figure is not drawn as written but in a more readable arrangement (figure-arrange). */
  arranged?: Arrangement;
  /** #1118: the slide writes the figure's title over this box (figure-title), so no type draws its own. */
  headed?: boolean;
  /** Columns of text stand at the bars of this chart: its plot keeps its place in the editable chart too, and its axis
   *  takes no more room than its numbers need (layout-block-under-chart). */
  pinned?: boolean;
}

/** How a box-and-line figure flows, and the sizes of its boxes and gaps; for a gantt chart, the style it is drawn in. */
export type Arrangement = Pick<DiagramSpec, "direction" | "layout"> & Partial<Pick<DiagramSpec, "gantt">>;

/** The figure that is drawn in `region`: in its arrangement, and without the title the slide writes over it. */
export const arrangedSpec = (spec: DiagramSpec, region: Pick<FigureBox, "arranged" | "headed"> | undefined): DiagramSpec =>
  (region?.arranged || region?.headed ? { ...spec, ...region.arranged, ...(region.headed ? { title: undefined } : {}) } : spec);

export interface PaintOptions {
  theme?: ThemeConfig;
  useHeaderBar?: boolean;
  /**
   * Suppress the diagram's OWN title (header bar or plain text). Used when the
   * diagram is embedded in a slide that already has a title placeholder, so the
   * two don't overlap/duplicate. Keeps preview and export in agreement.
   */
  omitTitle?: boolean;
  /**
   * Confine the whole diagram (shapes, edges, text, all uniformly scaled) into
   * this slide region (inches). Lets a diagram sit beside body text instead of
   * taking the full slide. Omit for the full-slide default. `textPt`: the size its node labels are raised to where
   * their boxes allow it (figure-text).
   */
  region?: FigureBox;
  /** Draw the node, line and group texts at the size they were laid out with (measuring only, figure-painted-extent). */
  plainText?: boolean;
  /**
   * Explicit scale+offset, used instead of fitting to `region`. The preview
   * passes a FIXED transform while dragging a node in a region diagram, so the
   * whole diagram doesn't rescale as the dragged node's bbox changes.
   */
  transform?: { scale: number; offsetX: number; offsetY: number };
  /**
   * The region SIZE the layout may compact itself toward before the uniform fit
   * (#388 — sequence diagrams tighten gaps/column spread so fonts stay legible; kpi, xychart and radar likewise).
   * Derived automatically from `region`; pass it explicitly when using a fixed
   * `transform` for a region-fitted diagram (the drag overlays), or the painter
   * would lay out full-slide while the transform expects the compacted layout.
   */
  layoutFit?: { w: number; h: number; textPt?: number; pt?: number };
}

/**
 * Wraps a DrawTarget to scale+translate everything into a sub-region, so the
 * painter can keep emitting full-slide coordinates while the output lands in a
 * box (diagram-beside-text). Font sizes and stroke widths scale uniformly too.
 */
export class TransformedTarget implements DrawTarget {
  private t: DrawTarget;
  private s: number;
  private ox: number;
  private oy: number;

  constructor(target: DrawTarget, scale: number, offsetX: number, offsetY: number) {
    this.t = target;
    this.s = scale;
    this.ox = offsetX;
    this.oy = offsetY;
  }

  private box(b: Box): Box {
    return { x: b.x * this.s + this.ox, y: b.y * this.s + this.oy, w: b.w * this.s, h: b.h * this.s };
  }
  private pt<P extends { x: number; y: number }>(p: P): P {
    return { ...p, x: p.x * this.s + this.ox, y: p.y * this.s + this.oy };
  }

  background(color: string): void {
    this.t.background(color);
  }
  shape(kind: ShapeType, box: Box, opts: { fill: string | null; line?: LineSpec; rectRadius?: number; opacity?: number }): void {
    this.t.shape(kind, this.box(box), {
      fill: opts.fill,
      ...(opts.opacity === undefined ? {} : { opacity: opts.opacity }),
      line: opts.line ? { ...opts.line, width: opts.line.width * this.s } : undefined,
      rectRadius: opts.rectRadius !== undefined ? opts.rectRadius * this.s : undefined,
    });
  }
  line(from: ConnectionPoint, to: ConnectionPoint, opts: EdgeLineOpts): void {
    this.t.line(this.pt(from), this.pt(to), { ...opts, width: opts.width * this.s });
  }
  text(lines: TextRun[], box: Box, opts: TextOpts): void {
    this.t.text(lines.map((l) => ({ ...l, fontSize: l.fontSize * this.s, ...(l.before ? { before: l.before * this.s } : {}) })), this.box(box), opts);
  }
  // Group boundaries pass straight through — the wrapped target records them and
  // the shapes land grouped in whatever (scaled) coordinates they end up at.
  beginGroup(): void {
    this.t.beginGroup();
  }
  endGroup(): void {
    this.t.endGroup();
  }
  path(segs: PathSeg[], opts: PathOpts): void {
    this.t.path?.(scaleSegs(segs, this.s, this.ox, this.oy), { ...opts, line: opts.line ? { ...opts.line, width: opts.line.width * this.s } : undefined, ...(opts.native?.radius ? { native: { ...opts.native, radius: opts.native.radius * this.s } } : {}) });
  }
  image(src: string, box: Box, opts: ImageOpts): void {
    this.t.image?.(src, this.box(box), { ...opts, radius: opts.radius !== undefined ? opts.radius * this.s : undefined });
  }
  wedge(cx: number, cy: number, r: number, startDeg: number, endDeg: number, opts: { fill: string; line?: LineSpec }): void {
    this.t.wedge(cx * this.s + this.ox, cy * this.s + this.oy, r * this.s, startDeg, endDeg, {
      fill: opts.fill,
      line: opts.line ? { ...opts.line, width: opts.line.width * this.s } : undefined,
    });
  }
}

/** fitTransform's default padding on each side of the region (inches). */
export const FIT_PAD = 0.12;

/** Fit a content bounding box into a region (preserve aspect, centered, padded). */
export function fitTransform(
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  region: Box,
  pad = FIT_PAD,
): { scale: number; offsetX: number; offsetY: number } {
  const bw = Math.max(bbox.maxX - bbox.minX, 0.01);
  const bh = Math.max(bbox.maxY - bbox.minY, 0.01);
  const availW = Math.max(region.w - 2 * pad, 0.1);
  const availH = Math.max(region.h - 2 * pad, 0.1);
  const scale = Math.min(availW / bw, availH / bh);
  const offsetX = region.x + pad + (availW - bw * scale) / 2 - bbox.minX * scale;
  const offsetY = region.y + pad + (availH - bh * scale) / 2 - bbox.minY * scale;
  return { scale, offsetX, offsetY };
}

/**
 * #918: the size (inches) a chart is laid out in so that fitTransform then draws it at ~1:1 in a region of size
 * `fit`. When the region is smaller than the chart needs (`min`: labels side by side, a readable plot), the size
 * grows with the region's aspect, so the fit shrinks only as far as needed — and never further than it would shrink
 * the full-slide layout, whose bounds are `full`. Never taller than the full-slide layout at the same scale.
 */
export function chartLayoutSize(
  fit: { w: number; h: number },
  min: { w: number; h: number },
  full: { minX: number; minY: number; maxX: number; maxY: number },
): { w: number; h: number } {
  const w = Math.max(fit.w - 2 * FIT_PAD, 0.1);
  const h = Math.max(fit.h - 2 * FIT_PAD, 0.1);
  const fullH = full.maxY - full.minY;
  const need = Math.max(1, min.w / w, min.h / h);
  const k = Math.min(need, Math.max(1, (full.maxX - full.minX) / w, fullH / h));
  return { w: w * k, h: Math.min(h, fullH) * k };
}

/** Resolved node style after merging classDefs + inline style onto defaults. */
export interface ResolvedStyle {
  fill?: string;
  border?: string;
  border_width: number;
  border_dash: boolean;
  font_color: string;
  font_size: number;
  font_bold: boolean;
}

export function scaledFontSize(
  baseSize: number,
  scale: number,
  minSize: number = 5,
): number {
  if (scale >= 1.0) return baseSize;
  return Math.max(baseSize * scale, minSize);
}

// ── Shared text-fit estimation (#228) ──
// One implementation for BOTH backends: the SVG preview shrinks overflowing shrink-labels via this
// estimate, and the PPTX writer bakes the SAME scale into the run font sizes — because PowerPoint's
// fit:"shrink" autofit is not recomputed until the text is edited (R7), preview and PPTX would
// otherwise disagree on every long label (R8: one meaning, one path).

/** The smallest text a PPTX may name (pt): Open XML's lower bound of a run's size (ST_TextFontSize, 100). It is
 *  unreadable all the same, which deck-diagnostics reports (#1141). */
export const MIN_TEXT_PT = 1;

export const PX_PER_PT = 96 / 72;

/** CJK/fullwidth code-point test (via code point → no literal CJK glyphs / irregular-whitespace lint). */
export function isCjkCode(o: number): boolean {
  return (o >= 0x3000 && o <= 0x9fff) || (o >= 0xac00 && o <= 0xd7a3) || (o >= 0xff00 && o <= 0xffef);
}

/** Estimated rendered width of a string at font size fs: CJK ≈ 1em, Latin ≈ 0.55em. Unit-agnostic
 *  (fs px → px, fs pt → pt). Errs slightly wide so shrink/wrap never leave text overflowing its box. */
export function estTextWidth(s: string, fs: number): number {
  let w = 0;
  for (const c of s) w += fs * (isCjkCode(c.charCodeAt(0)) ? 1.0 : 0.55);
  return w;
}

/**
 * Greedy width-based line wrap for opts.wrap labels (timeline event cards, quadrant cells,
 * swimlane headers, journey steps). Approximates the browser: break on spaces, hard-break
 * over-long tokens. Moved here from svg-writer so the PPTX shrink pre-computation measures the
 * same wrapped lines the preview draws (#228).
 *
 * `flow`: the text is one paragraph PowerPoint wraps by itself (a ```layout block's), so its rules apply — a break
 * after a hyphen inside a word, and the Japanese line-start / line-end rules (#928, line-break-rules). `flow.em`
 * (#884) measures by the real typeface instead of the shared estimate: the width in em of the character at an
 * index of `text`.
 */
export function wrapToWidth(text: string, maxW: number, fs: number, flow?: { em?: (ch: string, index: number) => number }): string[] {
  const em = flow?.em;
  const widthAt = (s: string, at: number): number => {
    if (!em) return estTextWidth(s, fs);
    let w = 0;
    for (const c of s) { w += fs * em(c, at); at += c.length; }
    return w;
  };
  if (widthAt(text, 0) <= maxW) return [text];

  // Tokenize into words, spaces, and individual CJK chars (which may break anywhere).
  let tokens: string[] = [];
  let buf = "";
  for (const c of [...text]) {
    if (c === " ") { if (buf) { tokens.push(buf); buf = ""; } tokens.push(" "); }
    else if (isCjkCode(c.charCodeAt(0))) { if (buf) { tokens.push(buf); buf = ""; } tokens.push(c); }
    else {
      if (flow && buf.length > 1 && buf.endsWith("-") && /[A-Za-z]/.test(c)) { tokens.push(buf); buf = ""; }
      buf += c;
    }
  }
  if (buf) tokens.push(buf);
  if (flow) tokens = joinUnbreakable(tokens);

  const lines: string[] = [];
  let cur = "";
  let at = 0; // index of `tok` in the text (the tokens are contiguous; `cur` ends where `tok` starts)
  for (let tok of tokens) {
    while (widthAt(tok, at) > maxW) { // hard-break a single token wider than the line
      const chars = [...tok];
      let i = 0, acc = 0, acc0 = 0;
      for (; i < chars.length; i++) { acc += widthAt(chars[i], at + acc0); acc0 += chars[i].length; if (acc > maxW) break; }
      i = Math.max(1, i);
      if (cur.trim()) { lines.push(cur.trim()); cur = ""; }
      const head = chars.slice(0, i).join("");
      lines.push(head);
      at += head.length;
      tok = chars.slice(i).join("");
    }
    if (cur !== "" && widthAt(cur + tok, at - cur.length) > maxW) { lines.push(cur.trim()); cur = tok === " " ? "" : tok; }
    else cur += tok;
    at += tok.length;
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines.length > 0 ? lines : [text];
}

/** The single shrink-to-fit ratio for a text block: 1 when the widest line fits `maxW`, else
 *  maxW / widest — mirrors PowerPoint fit:"shrink" scaling every line uniformly. `fs` and `maxW`
 *  must share a unit (both px or both pt). */
export function shrinkScale(lines: { text: string; fs: number }[], maxW: number): number {
  let widest = 0;
  for (const l of lines) widest = Math.max(widest, estTextWidth(l.text, l.fs));
  return widest > maxW ? maxW / widest : 1;
}
