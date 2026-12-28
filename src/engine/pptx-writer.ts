/**
 * PPTX Writer — Generates PowerPoint slides from DiagramSpec + layout positions.
 *
 * Thin PptxGenJS backend for the shared diagram painter (diagram-painter.ts).
 * All drawing/geometry lives in the painter; this file only maps abstract draw
 * commands onto editable PptxGenJS shapes, so the PPTX can never diverge from
 * the SVG live preview (both go through paintDiagram).
 */

import PptxGenJS from "pptxgenjs";
import JSZip from "jszip";
import type { DiagramSpec, ShapeType } from "./schema";
import type { ThemeConfig } from "./theme";
import { SLIDE_W, SLIDE_H, type ConnectionPoint } from "./layout-engine";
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
import { PX_PER_PT, shrinkScale, wrapToWidth, type ImageOpts } from "./draw-target";
import { segsBounds, type PathSeg } from "./svg-path-geom";
import { markJapaneseRuns } from "./text-lang";

// ── Constants ──

const PPTX_SHAPE_MAP: Record<ShapeType, string> = {
  rect: "rect",
  rounded_rect: "roundRect",
  diamond: "diamond",
  circle: "ellipse",
  oval: "ellipse",
  hexagon: "hexagon",
  class: "rect", // class boxes are drawn as a rect + compartment dividers/text
  // drawn specially by paintShape (start/end = circles, entity = box + divider);
  // these fallbacks only apply if ever passed through the generic shape path.
  start: "ellipse",
  end: "ellipse",
  entity: "rect",
  // Mermaid flowchart shapes (#269) — PowerPoint's native flowchart presets are an
  // exact geometric match, so these render as real editable PPTX shapes (no approximation).
  stadium: "flowChartTerminator",
  subroutine: "flowChartPredefinedProcess",
  parallelogram: "flowChartInputOutput",
  cylinder: "can",
};

function hexToRgb(hex: string): string {
  return hex.replace(/^#/, "");
}

// ── Group tree ──
//
// PptxGenJS emits a FLAT list of shapes (no native grouping), so the draw target
// can't build `<p:grpSp>` directly. Instead it records a tree of group boundaries
// keyed by leaf INDEX (the i-th shape/line/text call == the i-th shape in the
// generated slide XML, since PptxGenJS preserves call order). nestShapeXml() later
// walks this tree to wrap the extracted shapes into nested groups.
/** The smallest text a file may name (pt): Open XML's lower bound of a run's size (ST_TextFontSize 100, #1141). Text
 *  this small is unreadable all the same; deck-diagnostics says so (diagram-node-shrink). */
export const MIN_TEXT_PT = 1;

export type GroupNode = { kind: "leaf"; index: number } | { kind: "group"; children: GroupNode[] };

function countLeaves(nodes: GroupNode[]): number {
  let n = 0;
  for (const node of nodes) n += node.kind === "leaf" ? 1 : countLeaves(node.children);
  return n;
}

// ── PptxGenJS draw target ──

class PptxDrawTarget implements DrawTarget {
  private slide: PptxGenJS.Slide;
  // Group tree (see GroupNode). `groups` is the root child list; `stack` tracks
  // the currently-open group's child list. Every shape/line/text appends a leaf.
  readonly groups: GroupNode[] = [];
  private leafCount = 0;
  private stack: GroupNode[][];

  constructor(slide: PptxGenJS.Slide) {
    this.slide = slide;
    this.stack = [this.groups];
  }

  private addLeaf(): void {
    this.stack[this.stack.length - 1].push({ kind: "leaf", index: this.leafCount++ });
  }

  beginGroup(): void {
    const node: GroupNode = { kind: "group", children: [] };
    this.stack[this.stack.length - 1].push(node);
    this.stack.push(node.children);
  }
  endGroup(): void {
    if (this.stack.length > 1) this.stack.pop();
  }

  background(color: string): void {
    this.slide.background = { color: hexToRgb(color) };
  }

  shape(
    kind: ShapeType,
    box: Box,
    opts: { fill: string | null; line?: LineSpec; rectRadius?: number },
  ): void {
    this.addLeaf();
    const pptxShape = PPTX_SHAPE_MAP[kind] ?? "rect";
    const shapeOpts: PptxGenJS.ShapeProps = {
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      fill: opts.fill === null ? { type: "none" } : { color: hexToRgb(opts.fill) },
    };
    if (opts.line) {
      const line: Record<string, unknown> = { width: opts.line.width };
      if (opts.line.color !== undefined) line.color = hexToRgb(opts.line.color);
      if (opts.line.dash !== undefined) line.dashType = opts.line.dash ? "dash" : "solid";
      shapeOpts.line = line as PptxGenJS.ShapeLineProps;
    }
    if (opts.rectRadius !== undefined) shapeOpts.rectRadius = opts.rectRadius;
    this.slide.addShape(pptxShape as keyof typeof PptxGenJS.ShapeType, shapeOpts);
  }

  line(from: ConnectionPoint, to: ConnectionPoint, opts: EdgeLineOpts): void {
    this.addLeaf();
    const x = Math.min(from.x, to.x);
    const y = Math.min(from.y, to.y);
    // A straight line has a side of exactly 0: with 0.001in instead, PowerPoint drew it one pixel askew (#1097).
    const w = Math.abs(to.x - from.x);
    const h = Math.abs(to.y - from.y);
    this.slide.addShape("line", {
      x,
      y,
      w,
      h,
      line: {
        color: hexToRgb(opts.color),
        width: opts.width,
        dashType: opts.dash ? "dash" : "solid",
        endArrowType: opts.arrow ? (opts.openArrow ? "arrow" : "triangle") : "none",
      },
      flipH: to.x < from.x,
      flipV: to.y < from.y,
    });
  }

  wedge(cx: number, cy: number, r: number, startDeg: number, endDeg: number, opts: { fill: string; line?: LineSpec }): void {
    this.addLeaf();
    const shapeOpts: Record<string, unknown> = {
      x: cx - r, y: cy - r, w: 2 * r, h: 2 * r,
      angleRange: [startDeg, endDeg],
      fill: { color: hexToRgb(opts.fill) },
    };
    if (opts.line) {
      const line: Record<string, unknown> = { width: opts.line.width };
      if (opts.line.color !== undefined) line.color = hexToRgb(opts.line.color);
      shapeOpts.line = line;
    }
    this.slide.addShape("pie" as keyof typeof PptxGenJS.ShapeType, shapeOpts as PptxGenJS.ShapeProps);
  }

  /** #854: one `<a:custGeom>` per path; points are relative to the shape's frame (inches). PptxGenJS cannot
   *  write round caps (`opts.round`) — the caller post-processes (layout-block-ooxml.roundCustGeomLines). */
  path(segs: PathSeg[], opts: { fill: string | null; line?: LineSpec; round?: boolean }): void {
    if (segs.length === 0) return;
    this.addLeaf();
    const b = segsBounds(segs);
    const x = b.minX, y = b.minY;
    const points = segs.map((g) =>
      g.op === "Z" ? { close: true as const }
        : g.op === "C" ? { x: g.x - x, y: g.y - y, curve: { type: "cubic" as const, x1: g.x1 - x, y1: g.y1 - y, x2: g.x2 - x, y2: g.y2 - y } }
          : { x: g.x - x, y: g.y - y, ...(g.op === "M" ? { moveTo: true } : {}) });
    const props: Record<string, unknown> = {
      x, y, w: Math.max(b.maxX - x, 0.001), h: Math.max(b.maxY - y, 0.001), points,
      fill: opts.fill === null ? { type: "none" } : { color: hexToRgb(opts.fill) },
    };
    if (opts.line) props.line = { width: opts.line.width, ...(opts.line.color !== undefined ? { color: hexToRgb(opts.line.color) } : {}) };
    this.slide.addShape("custGeom" as keyof typeof PptxGenJS.ShapeType, props as PptxGenJS.ShapeProps);
  }

  /** #856: a placeholder rect named SlideCraftImage-N (keeps the group tree's leaf order); the caller swaps it
   *  for a `<p:pic>` whose media it owns (layout-block-ooxml) — the scratch deck's own media never leaves. */
  readonly images: Array<{ src: string; box: Box } & ImageOpts> = [];
  image(src: string, box: Box, opts: ImageOpts): void {
    this.addLeaf();
    this.slide.addShape("rect", { x: box.x, y: box.y, w: box.w, h: box.h, objectName: `SlideCraftImage-${this.images.length}` });
    this.images.push({ src, box, ...opts });
  }

  text(lines: TextRun[], box: Box, opts: TextOpts): void {
    this.addLeaf();
    const container: PptxGenJS.TextPropsOptions = { x: box.x, y: box.y, w: box.w, h: box.h };
    container.align = opts.align;
    if (opts.valign !== undefined) container.valign = opts.valign;
    if (opts.shrink) container.fit = "shrink";
    if (opts.wrap) container.wrap = true;
    if (opts.tight) Object.assign(container, { margin: 0, wrap: false });
    // #938: the shared shrink / wrap rule measures against the whole box, as the preview does. PowerPoint's default
    // 0.1in side insets would re-wrap a line that fits the box but not "box − 0.2in", so such texts carry none.
    if (opts.shrink || opts.wrap) container.margin = 0;

    // #228 (R7): PowerPoint does NOT apply fit:"shrink" until the text is next edited — PptxGenJS
    // writes a bare <a:normAutofit/> — so an overflowing label rendered full-size and wrapped while
    // the SVG preview had already shrunk it. Bake the preview's EXACT shrink into the run sizes
    // (shared shrinkScale, same px rounding, wrap-aware so wrapped blocks measure their widest
    // line). scale == 1 (fitting text) keeps its size; the normAutofit stays as belt-and-suspenders.
    if (opts.shrink) {
      const maxWPx = box.w * 96 - 2; // the preview's available width: box minus its 1px side pads
      const vlines = lines.flatMap((r) => {
        const fsPx = Math.round(r.fontSize * PX_PER_PT * 10) / 10; // SvgDrawTarget's rounding
        return (opts.wrap ? wrapToWidth(r.text, maxWPx, fsPx) : [r.text])
          .filter((p) => p !== "")
          .map((p) => ({ text: p, fs: fsPx }));
      });
      const s = shrinkScale(vlines, maxWPx);
      if (s < 1) lines = lines.map((r) => ({ ...r, fontSize: Math.round(r.fontSize * s * 100) / 100 }));
    }

    lines = lines.map((r) => (r.fontSize < MIN_TEXT_PT ? { ...r, fontSize: MIN_TEXT_PT } : r));

    if (opts.lineHeight !== undefined) {
      // #854/#857: exact boxes — zero insets, an exact line pitch; a line may hold several styled parts.
      container.margin = 0;
      const j0 = opts.joins; // #881: one paragraph — the line ends carry the source's join, no break
      const runs = lines.flatMap((r, i) => (r.parts ?? [{ text: r.text }]).map((p, j, ps) => ({
        text: j0 && j === ps.length - 1 ? p.text + (j0[i] ?? "") : p.text,
        options: {
          fontSize: r.fontSize, fontFace: r.fontFace, color: hexToRgb(p.color ?? r.color), bold: p.bold ?? r.bold, ...(p.italic ? { italic: true } : {}),
          lineSpacing: Math.round(r.fontSize * opts.lineHeight! * 100) / 100, align: opts.align,
          ...(!j0 && i < lines.length - 1 && j === ps.length - 1 ? { breakLine: true } : {}),
        },
      })));
      this.slide.addText(runs, container);
      return;
    }

    if (lines.length === 1) {
      const r = lines[0];
      this.slide.addText(r.text, {
        ...container,
        fontSize: r.fontSize,
        fontFace: r.fontFace,
        color: hexToRgb(r.color),
        bold: r.bold,
      });
    } else {
      const runs = lines.map((r, i) => ({ // one TextRun = one line, as in the preview
        text: r.text,
        options: {
          fontSize: r.fontSize,
          fontFace: r.fontFace,
          color: hexToRgb(r.color),
          bold: r.bold,
          align: opts.align,
          breakLine: i < lines.length - 1,
        },
      }));
      this.slide.addText(runs, container);
    }
  }
}

// ── Main Render Function ──

export interface RenderOptions {
  theme?: ThemeConfig;
  useHeaderBar?: boolean;
  omitTitle?: boolean;
  /** Confine the diagram to a slide region (inches) — diagram-beside-text. */
  region?: PaintOptions["region"];
  templatePath?: string;
}

export function renderDiagram(
  spec: DiagramSpec,
  options: RenderOptions = {},
): PptxGenJS {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDE", width: SLIDE_W, height: SLIDE_H });
  pptx.layout = "WIDE";

  const slide = pptx.addSlide();
  paintDiagram(new PptxDrawTarget(slide), spec, options);
  return pptx;
}

// ── Convenience Functions ──

export async function renderToBuffer(
  spec: DiagramSpec,
  options: RenderOptions = {},
): Promise<Uint8Array> {
  const pptx = renderDiagram(spec, options);
  const data = await pptx.write({ outputType: "uint8array" });
  return data as Uint8Array;
}

export async function renderToBase64(
  spec: DiagramSpec,
  options: RenderOptions = {},
): Promise<string> {
  const pptx = renderDiagram(spec, options);
  const data = await pptx.write({ outputType: "base64" });
  return data as string;
}

/**
 * Render a diagram AND return its group tree, so the embedded deck path
 * (placeholder-filler) can nest the loose shapes into PowerPoint groups via
 * nestShapeXml(). The standalone renderToBuffer stays flat (used by goldens).
 */
export async function renderToBufferWithGroups(
  spec: DiagramSpec,
  options: RenderOptions = {},
): Promise<{ buffer: Uint8Array; groups: GroupNode[]; images: PptxDrawTarget["images"] }> {
  return paintToBufferWithGroups((target) => paintDiagram(target, spec, options));
}

/** Run ANY draw commands on a scratch PptxGenJS slide → its flat buffer + group tree. The one
 *  PptxGenJS round trip behind both the embedded diagram and the group-cell overlay (#400/#401). */
async function paintToBufferWithGroups(paint: (target: DrawTarget) => void): Promise<{ buffer: Uint8Array; groups: GroupNode[]; images: PptxDrawTarget["images"] }> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDE", width: SLIDE_W, height: SLIDE_H });
  pptx.layout = "WIDE";
  const slide = pptx.addSlide();
  const target = new PptxDrawTarget(slide);
  paint(target);
  const data = await pptx.write({ outputType: "uint8array" });
  return { buffer: data as Uint8Array, groups: target.groups, images: target.images };
}

/** Draw commands → the shapes' XML, nested into <p:grpSp> per the paint's group tree — what an embedded
 *  figure / overlay contributes to a template slide (placeholder-filler). "" if no slide came out. */
export async function paintToShapeXml(paint: (target: DrawTarget) => void): Promise<string> {
  return (await paintToShapeXmlWithImages(paint)).xml;
}

/** paintToShapeXml + the pictures drawn (#856), in SlideCraftImage-N order, for the caller to embed. */
export async function paintToShapeXmlWithImages(paint: (target: DrawTarget) => void): Promise<{ xml: string; images: PptxDrawTarget["images"] }> {
  const { buffer, groups, images } = await paintToBufferWithGroups(paint);
  const slideXml = await (await JSZip.loadAsync(buffer)).file("ppt/slides/slide1.xml")?.async("string");
  return { xml: slideXml ? markJapaneseRuns(nestShapeXml(slideXml, groups)) : "", images };
}

/** Give every <p:cNvPr> in `xml` a fresh id from `start` up, in document order — one pass, so an id
 *  already rewritten is never rewritten again. Returns the next free id. */
export function renumberShapeIds(xml: string, start: number): { xml: string; next: number } {
  let id = start;
  const out = xml.replace(/(<p:cNvPr\b[^>]*?\bid=")\d+"/g, (_m, pre: string) => `${pre}${id++}"`);
  return { xml: out, next: id };
}

/**
 * Wrap a flat PptxGenJS slide's shapes into nested `<p:grpSp>` groups per a group
 * tree. Shapes are matched in document order (== draw-call order == leaf index).
 * Each group's xfrm uses chOff==off / chExt==ext so children keep their absolute
 * coordinates (a pure container — no reposition/scale). Falls back to flat output
 * if the leaf count doesn't match the shapes found (defensive; never drops shapes).
 */
export function nestShapeXml(slideXml: string, groups: GroupNode[]): string {
  const shapes =
    slideXml.match(/<p:sp>[\s\S]*?<\/p:sp>|<p:cxnSp>[\s\S]*?<\/p:cxnSp>/g) ?? [];
  if (countLeaves(groups) !== shapes.length) {
    return shapes.join(""); // structure drifted — stay flat rather than corrupt output
  }
  let gid = 7000;
  type B = { x: number; y: number; w: number; h: number };
  const boxOf = (xml: string): B | null => {
    const off = xml.match(/<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>/);
    const ext = xml.match(/<a:ext cx="(\d+)" cy="(\d+)"\s*\/>/);
    if (!off || !ext) return null;
    return { x: +off[1], y: +off[2], w: +ext[1], h: +ext[2] };
  };
  const emit = (node: GroupNode): { xml: string; box: B | null } => {
    if (node.kind === "leaf") {
      const s = shapes[node.index];
      return { xml: s, box: boxOf(s) };
    }
    const kids = node.children.map(emit);
    const inner = kids.map((k) => k.xml).join("");
    const boxes = kids.map((k) => k.box).filter((b): b is B => b !== null);
    if (boxes.length === 0) return { xml: inner, box: null }; // nothing positioned → don't wrap
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    const w = Math.max(...boxes.map((b) => b.x + b.w)) - x;
    const h = Math.max(...boxes.map((b) => b.y + b.h)) - y;
    const id = gid++;
    const xml =
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="g${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/>` +
      `<a:chOff x="${x}" y="${y}"/><a:chExt cx="${w}" cy="${h}"/></a:xfrm></p:grpSpPr>` +
      inner +
      `</p:grpSp>`;
    return { xml, box: { x, y, w, h } };
  };
  return groups.map((n) => emit(n).xml).join("");
}
