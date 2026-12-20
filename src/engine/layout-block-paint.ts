/**
 * layout-block-paint.ts — #824 spike: the ONE painter of a ```layout block. parse (layout-block-parse) →
 * boxes (layout-block-flex) → DrawTarget calls. The SVG preview (renderPaintToSvg) and the PPTX export
 * (paintToShapeXml) both call paintLayoutBlock, so the two outputs come from the same boxes (R8) — the
 * same contract as the diagram painter and the group overlay.
 *
 * Output is NATIVE and editable: a box with a fill/border is a (rounded) rectangle, text is a text box in
 * the theme's heading/body font (font references resolved per target, diagram-fonts), an icon is one
 * custGeom outline. Each `div` that holds children becomes one group (a card moves as one object).
 *
 * Colours resolve only through the template's theme colours, so a block can never leave the brand.
 * Diagnostics (overflow / min-font / contrast / unknown CSS, tag, icon) come from the same pass the
 * painter reads. Pure logic (R2).
 */
import type { DrawTarget, TextRun } from "./draw-target";
import { MAJOR_FONT_REF, MINOR_FONT_REF } from "./diagram-fonts";
import { parseLayoutBlock, type ColorRef, type LIssue } from "./layout-block-parse";
import { layoutBlock, LAYOUT_LH, type Laid } from "./layout-block-flex";
import { LUCIDE_ICONS } from "./lucide-icons";
import { scaleSegs, svgNodeToSegs } from "./svg-path-geom";
import { fitImageInBox } from "./visual-placement";

type Box = { x: number; y: number; w: number; h: number };

/** Theme colours used when no template is given (the built-in Midnight palette's roles). */
const FALLBACK_THEME: Record<string, string> = {
  tx1: "1E293B", tx2: "334155", bg1: "FFFFFF", bg2: "F1F5F9", dk1: "1E293B", lt1: "FFFFFF",
  accent1: "1E2761", accent2: "4A90D9", accent3: "F59E0B", accent4: "10B981", accent5: "EF4444", accent6: "8B5CF6",
};
/** Friendly aliases an LLM tends to write → the OOXML scheme slot. */
const ALIAS: Record<string, string> = { text: "tx1", text2: "tx2", background: "bg1", background2: "bg2", primary: "accent1", secondary: "accent2" };

export interface LayoutBlockOpts {
  /** The bound placeholder's body size (pt) — `medium`; the steps scale from it, so sizes follow the template. */
  basePt: number;
  /** TemplateData.themeColors (clrMap-resolved scheme slot → hex). Absent → FALLBACK_THEME. */
  themeColors?: Record<string, string>;
  /** The slide background under the block (contrast check for text not on a filled box). */
  pageBg?: string;
  /** false → skip the contrast check (the caller has no template colours, so the fallback palette would
   *  judge colours the export never uses). Default true. */
  checkContrast?: boolean;
}

export interface LayoutBlockPlan { laid: Laid; issues: LIssue[]; colors: Record<string, string> }

const hex = (h: string) => h.replace(/^#/, "").toUpperCase();

function resolveColor(c: ColorRef | undefined, colors: Record<string, string>, issues: LIssue[], fallback: string): string {
  if (!c) return fallback;
  const slot = (t: string) => {
    if (t === "white") return "FFFFFF";
    if (t === "black") return "000000";
    const v = colors[ALIAS[t] ?? t];
    if (!v) issues.push({ code: "color", message: `テーマに無い色です: --${t}（accent1〜6・tx1/tx2・bg1/bg2 が使えます）` });
    return v ? hex(v) : fallback;
  };
  const base = slot(c.token);
  if (!c.mix) return base;
  const other = slot(c.mix.with);
  const p = c.mix.pct / 100;
  const ch = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16);
  return [0, 2, 4].map((i) => Math.round(ch(base, i) * p + ch(other, i) * (1 - p)).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** WCAG 2.x contrast ratio of two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [0, 2, 4].map((i) => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(hex(a)), lum(hex(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Which review rule an issue belongs to: the block does not fit / read well, or it used something
 *  outside the subset (ignored). */
export const issueRule = (i: LIssue): "layout-block-fit" | "layout-block-unsupported" =>
  i.code === "overflow" || i.code === "min-font" || i.code === "contrast" ? "layout-block-fit" : "layout-block-unsupported";

/** Parse + lay out + check. What both the painter and the diagnostics read. */
export function planLayoutBlock(src: string, box: Box, opts: LayoutBlockOpts): LayoutBlockPlan {
  const { root, issues } = parseLayoutBlock(src);
  const colors = { ...FALLBACK_THEME, ...(opts.themeColors ?? {}) };
  const laid = layoutBlock(root, box, { basePt: opts.basePt, issues });
  // Contrast + icon checks walk the laid tree with the nearest filled ancestor as the background.
  const walk = (l: Laid, bg: string) => {
    const own = l.node.t === "box" && l.node.style.bg ? resolveColor(l.node.style.bg, colors, issues, bg) : bg;
    if (l.node.t === "text" && l.lines?.length && opts.checkContrast !== false) {
      const fg = resolveColor(l.color, colors, issues, hex(colors.tx1));
      const large = (l.pt ?? 0) >= 18 || ((l.pt ?? 0) >= 14 && l.bold);
      const fgs = [fg, ...(l.parts ?? []).flat().filter((p) => p.color).map((p) => resolveColor(p.color, colors, issues, fg))]; // #857: coloured stretches too
      const worst = Math.min(...fgs.map((c) => contrastRatio(c, own)));
      if (worst < (large ? 3 : 4.5)) issues.push({ code: "contrast", message: `文字と背景のコントラストが低すぎます（${worst.toFixed(1)}:1）: ${l.lines[0].slice(0, 20)}` });
    }
    if (l.node.t === "icon" && !LUCIDE_ICONS[l.node.name]) issues.push({ code: "icon", message: `使えないアイコン名です: ${l.node.name}` });
    for (const k of l.kids) walk(k, own);
  };
  walk(laid, hex(opts.pageBg ?? colors.bg1));
  const seen = new Set<string>();
  return { laid, colors, issues: issues.filter((i) => (seen.has(i.message) ? false : (seen.add(i.message), true))) };
}

function paintLaid(dt: DrawTarget, l: Laid, colors: Record<string, string>): void {
  const sink: LIssue[] = []; // colour problems were already reported by planLayoutBlock
  const n = l.node;
  if (n.t === "box") {
    const grouped = l.kids.length > 0 && (n.style.bg || n.style.border);
    if (grouped) dt.beginGroup();
    if (n.style.bg || n.style.border) {
      const fill = n.style.bg ? resolveColor(n.style.bg, colors, sink, "FFFFFF") : null;
      const line = n.style.border ? { color: resolveColor(n.style.border.color, colors, sink, hex(colors.tx1)), width: n.style.border.pt } : undefined;
      const r = n.style.radius ?? 0;
      dt.shape(r > 0 ? "rounded_rect" : "rect", { x: l.x, y: l.y, w: l.w, h: l.h }, { fill, line, ...(r > 0 ? { rectRadius: r } : {}) });
    }
    for (const k of l.kids) paintLaid(dt, k, colors);
    if (grouped) dt.endGroup();
    return;
  }
  if (n.t === "text") {
    if (!l.lines?.length) return;
    const color = resolveColor(l.color, colors, sink, hex(colors.tx1));
    const face = n.tag === "p" ? MINOR_FONT_REF : MAJOR_FONT_REF;
    const runs: TextRun[] = l.lines.map((text, i) => ({
      text, fontSize: l.pt!, fontFace: face, color, bold: !!l.bold,
      ...(l.parts ? { parts: l.parts[i].map((p) => ({ text: p.text, bold: p.bold, italic: p.italic, color: p.color ? resolveColor(p.color, colors, sink, color) : undefined })) } : {}),
    }));
    dt.text(runs, { x: l.x, y: l.y, w: l.w, h: l.h }, { align: l.textAlign ?? "left", valign: "top", lineHeight: LAYOUT_LH });
    return;
  }
  if (n.t === "img") { // #856: the Markdown image's crop/letterbox rule (fitImageInBox, R8)
    const fitted = fitImageInBox({ x: l.x, y: l.y, w: l.w, h: l.h }, n.style.fit ?? "contain", n.aspect);
    const geom = n.style.circle ? "ellipse" : (n.style.radius ?? 0) > 0 ? "roundRect" : "rect";
    dt.image?.(n.src, fitted.rect, { srcRect: fitted.srcRect, geom, radius: n.style.radius, alt: n.alt });
    return;
  }
  if (n.t === "svg") { // #856: viewBox fitted into the box (meet, centred); one outline per shape
    const [vx, vy, vw, vh] = n.vb;
    const s = Math.min(l.w / vw, l.h / vh);
    const ox = l.x + (l.w - vw * s) / 2 - vx * s, oy = l.y + (l.h - vh * s) / 2 - vy * s;
    if (!dt.path) return;
    if (n.shapes.length > 1) dt.beginGroup();
    for (const sh of n.shapes) {
      const fill = sh.fill ? resolveColor(sh.fill, colors, sink, hex(colors.accent1)) : null;
      const line = sh.stroke ? { color: resolveColor(sh.stroke, colors, sink, hex(colors.tx1)), width: sh.sw * s * 72 } : undefined;
      dt.path(scaleSegs(svgNodeToSegs(sh.node), s, ox, oy), { fill, line });
    }
    if (n.shapes.length > 1) dt.endGroup();
    return;
  }
  const icon = LUCIDE_ICONS[n.name];
  if (!icon || !dt.path) return;
  const s = l.w / 24; // lucide's 24-unit grid → the icon box
  const segs = scaleSegs(icon.flatMap(svgNodeToSegs), s, l.x, l.y);
  dt.path(segs, { fill: null, line: { color: resolveColor(l.color, colors, sink, hex(colors.accent1)), width: 2 * s * 72 }, round: true });
}

/** Paint a ```layout source into `box`. Returns the diagnostics of the same pass. */
export function paintLayoutBlock(dt: DrawTarget, src: string, box: Box, opts: LayoutBlockOpts): LIssue[] {
  const plan = planLayoutBlock(src, box, opts);
  paintLaid(dt, plan.laid, plan.colors);
  return plan.issues;
}
