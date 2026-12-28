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
import { MAJOR_FONT_REF, MINOR_FONT_REF, type DiagramFonts } from "./diagram-fonts";
import { parseLayoutBlock, type ColorRef, type LIssue } from "./layout-block-parse";
import { applyLum, toScheme, type SchemeRefs, type SchemeSpec } from "./layout-block-color";
import { contrastRatio } from "./contrast";
export { contrastRatio };
import { DEFAULT_INSETS, type TextInsets } from "./text-insets";
import { chartAccents } from "./layout-block-chart-colors";
import { brokenWord, LAYOUT_LH, type Laid } from "./layout-block-flex";
import { layoutBlock } from "./layout-block-tighten";
import { brokenValue } from "./layout-block-value";
import { checkDrawing, layoutSvg, paintDrawing } from "./layout-block-svg";
import { LUCIDE_ICONS } from "./lucide-icons";
import { scaleSegs, svgNodeToSegs } from "./svg-path-geom";
import { fitImageInBox, SLIDE_IN } from "./image-fit";

type Box = { x: number; y: number; w: number; h: number };

/** Theme colours used when no template is given (the built-in Midnight palette's roles). */
const FALLBACK_THEME: Record<string, string> = {
  tx1: "1E293B", tx2: "334155", bg1: "FFFFFF", bg2: "F1F5F9", dk1: "1E293B", lt1: "FFFFFF",
  accent1: "1E2761", accent2: "4A90D9", accent3: "F59E0B", accent4: "10B981", accent5: "EF4444", accent6: "8B5CF6",
};

export interface LayoutBlockOpts {
  /** The block's `medium` size (pt), from layoutBlockBasePt; the steps scale from it, so sizes follow the template. */
  basePt: number;
  /** TemplateData.themeColors (clrMap-resolved scheme slot → hex). Absent → FALLBACK_THEME. */
  themeColors?: Record<string, string>;
  /** The slide background under the block (contrast check for text not on a filled box). */
  pageBg?: string;
  /** false → skip the contrast check (the caller has no template colours, so the fallback palette would
   *  judge colours the export never uses). Default true. */
  checkContrast?: boolean;
  /** The template's typefaces (diagramFontsFor): the lines are measured by their widths (#884). Preview, export
   *  and diagnostics must pass the same ones; absent → the shared estimate. */
  fonts?: DiagramFonts;
  /** PPTX export only (layout-block-ooxml): colours are emitted as theme references through this. */
  schemeRefs?: SchemeRefs;
}

/** #1107: the largest `medium` of a block on a 7.5in-high slide — the largest body size of the bundled templates. */
const MAX_BASE_PT = 20;

/** The `medium` size (pt) of a ```layout block in this placeholder: its body size, capped in proportion to the slide
 *  height. A template written for a few large bullets (28–32pt, the Office default) would push cards and figures out of
 *  the box. One value per box, never per content. Preview, export and diagnostics all read it (R8). */
export function layoutBlockBasePt(ph: { style: { fontSize: number }; slideSize?: { h: number } }): number {
  return Math.min(ph.style.fontSize, (MAX_BASE_PT * (ph.slideSize?.h ?? SLIDE_IN.h)) / SLIDE_IN.h);
}

/** #1224: where a ```layout block is drawn in this placeholder: from where its text would start to where it would end.
 *  A company template keeps space at the left and right (0.1in unless it says otherwise), and a block over the whole box
 *  would stand left of the title's text. The height stays whole. Preview, export, diagnostics and the drawn groups all
 *  read it (R8). */
export function layoutBlockBox({ style }: { style: Box & { insets?: Readonly<TextInsets> } }): Box {
  const { l, r } = style.insets ?? DEFAULT_INSETS;
  return { x: style.x + l, y: style.y, w: style.w - l - r, h: style.h };
}

/** `basePt` = the body text it was laid out with: smaller than asked when the block was tightened to fit. */
/** `charted`: the accents drawn in another colour than the theme's, that of the block's charts (chartAccents). */
export interface LayoutBlockPlan { laid: Laid; basePt: number; issues: LIssue[]; colors: Record<string, string>; charted: Record<string, string> }

const hex = (h: string) => h.replace(/^#/, "").toUpperCase();

const WHITE: ColorRef = { token: "white" };
const TX1: ColorRef = { token: "tx1" };
const BG1: ColorRef = { token: "bg1" };
const ACCENT1: ColorRef = { token: "accent1" };

/** The hex PowerPoint shows for a colour reference (ADR-0044 D0: the theme reference is the truth; this
 *  is its rendering, so the preview and the contrast check see what PowerPoint will). An unknown slot is
 *  reported and replaced by `fallback`. */
function resolveColor(c: ColorRef | undefined, colors: Record<string, string>, issues: LIssue[], fallback: ColorRef): string {
  const ref = c ?? fallback;
  if (ref.token === "white") return "FFFFFF";
  if (ref.token === "black") return "000000";
  const spec = toScheme(ref, colors)!;
  const v = colors[spec.val];
  if (!v) {
    issues.push({ code: "color", message: `テーマに無い色です: --${ref.token}（accent1〜6・tx1/tx2・bg1/bg2 が使えます）` });
    return resolveColor(fallback, colors, issues, fallback === TX1 ? WHITE : TX1);
  }
  return applyLum(hex(v), spec.lumMod, spec.lumOff, spec.satMod);
}

/** The hex a colour reference is drawn in (the slide form's swatches, #1002). */
export const layoutColorHex = (c: ColorRef, themeColors?: Record<string, string>): string =>
  resolveColor(c, { ...FALLBACK_THEME, ...themeColors }, [], TX1);

/** #1069: the hex ("#RRGGBB") a laid box is filled with, or undefined when it has no fill. */
export const contentFillOf = (l: Laid, colors: Record<string, string>): string | undefined =>
  l.node.t === "box" && l.node.style.bg ? `#${resolveColor(l.node.style.bg, colors, [], WHITE)}` : undefined;

/** The colour a draw call gets: the rendered hex, or — exporting — the theme reference's placeholder. */
function paintColor(c: ColorRef | undefined, colors: Record<string, string>, fallback: ColorRef, refs?: Pick<SchemeRefs, "token">): string {
  const ref = c ?? fallback;
  if (!refs || ref.token === "white" || ref.token === "black") return resolveColor(ref, colors, [], fallback);
  const spec = toScheme(ref, colors)!;
  return colors[spec.val] ? refs.token(spec) : paintColor(fallback, colors, fallback === TX1 ? WHITE : TX1, refs);
}

/** What WCAG asks of large text. Small text between this and 4.5 is still read, so it is only a hint. */
export const LARGE_CONTRAST = 3;

/** Which review rule an issue belongs to: the block does not fit / read well, or it used something
 *  outside the subset (ignored). `tight` = the block reads, with little to spare. */
const FIT_CODES: ReadonlySet<LIssue["code"]> = new Set(["overflow", "min-font", "contrast", "word-break", "overlap"]);
export const issueRule = (i: LIssue): "layout-block-fit" | "layout-block-tight" | "layout-block-unsupported" =>
  !FIT_CODES.has(i.code) ? "layout-block-unsupported" : i.weak ? "layout-block-tight" : "layout-block-fit";

/** The contrast text of any size can be read at. */
const READABLE = 4.5;

/** Parse + lay out + check. What both the painter and the diagnostics read. */
export function planLayoutBlock(src: string, box: Box, opts: LayoutBlockOpts): LayoutBlockPlan {
  const { root, issues } = parseLayoutBlock(src);
  const theme = { ...FALLBACK_THEME, ...(opts.themeColors ?? {}) };
  const charted = opts.themeColors ? chartAccents(root, theme, hex(opts.pageBg ?? theme.bg1), (c) => resolveColor(c, theme, [], WHITE)) : {};
  const colors = { ...theme, ...charted };
  const laid = layoutBlock(root, box, { basePt: opts.basePt, issues, fonts: opts.fonts });
  // Contrast + icon checks walk the laid tree with the nearest filled ancestor as the background.
  const walk = (l: Laid, bg: string, filled: boolean) => {
    const fill = l.node.t === "box" ? l.node.style.bg : undefined;
    const own = fill ? resolveColor(fill, colors, issues, WHITE) : bg;
    if (l.node.t === "text" && l.lines?.length) {
      const cut = brokenWord(l);
      if (cut) issues.push({ code: "word-break", at: cut, message: `枠の幅が足りず、数字や単語の途中で改行されます: ${cut}。文字を小さくするか、枠を広げてください` });
      const value = cut ? undefined : brokenValue(l);
      if (value) issues.push({ code: "word-break", at: value.text, ...(value.soft ? { weak: true as const } : {}), message: `枠の幅が足りず、数字と単位が 2 行に分かれます: ${value.text}。値を短くするか、横に並べる数を減らしてください` });
      const large = (l.pt ?? 0) >= 18 || ((l.pt ?? 0) >= 14 && l.bold);
      const min = large ? LARGE_CONTRAST : READABLE;
      // #948: text with no colour of its own, on a filled box where the default tx1 is unreadable (a pale card
      // on a dark template), takes bg1 when that reads better. Set on the plan, so preview and PPTX agree.
      // The same limit for every size: a heading and the line under it must not get two colours in one box.
      if (!l.color && filled) {
        const [tx, bg1] = [TX1, BG1].map((c) => contrastRatio(resolveColor(c, colors, [], TX1), own));
        if (tx < READABLE && bg1 > tx) l.color = BG1;
      }
      if (opts.checkContrast === false) return;
      const fg = resolveColor(l.color, colors, issues, TX1);
      const fgs = [fg, ...(l.parts ?? []).flat().filter((p) => p.color).map((p) => resolveColor(p.color, colors, issues, l.color ?? TX1))]; // #857: coloured stretches too
      const worst = Math.min(...fgs.map((c) => contrastRatio(c, own)));
      if (worst < min) issues.push({ code: "contrast", at: l.lines[0].slice(0, 20), ...(worst >= LARGE_CONTRAST ? { weak: true as const } : {}), message: `文字と背景のコントラストが低すぎます（${worst.toFixed(1)}:1）: ${l.lines[0].slice(0, 20)}` });
    }
    if (l.node.t === "svg") {
      l.drawing = layoutSvg(l.node, l, laid.basePt, opts.fonts);
      issues.push(...checkDrawing(l.drawing, l, { hexOf: (c, fallback) => resolveColor(c, colors, issues, fallback), contrast: contrastRatio, bg: own, checkContrast: opts.checkContrast !== false }));
    }
    if (l.node.t === "icon" && !LUCIDE_ICONS[l.node.name]) issues.push({ code: "icon", message: `使えないアイコン名です: ${l.node.name}` });
    for (const k of l.kids) walk(k, own, filled || !!fill);
  };
  walk(laid, hex(opts.pageBg ?? colors.bg1), false);
  const seen = new Set<string>();
  return { laid, basePt: laid.basePt, colors, charted, issues: issues.filter((i) => (seen.has(i.message) ? false : (seen.add(i.message), true))) };
}

function paintLaid(dt: DrawTarget, l: Laid, colors: Record<string, string>, refs?: Pick<SchemeRefs, "token">): void {
  // colour problems were already reported by planLayoutBlock
  const pc = (c: ColorRef | undefined, fallback: ColorRef) => paintColor(c, colors, fallback, refs);
  const n = l.node;
  if (n.t === "box") {
    const grouped = l.kids.length > 0 && (n.style.bg || n.style.border);
    if (grouped) dt.beginGroup();
    if (n.style.bg || n.style.border) {
      const fill = n.style.bg ? pc(n.style.bg, WHITE) : null;
      const line = n.style.border ? { color: pc(n.style.border.color, TX1), width: n.style.border.pt } : undefined;
      const r = n.style.radius ?? 0;
      dt.shape(r > 0 ? "rounded_rect" : "rect", { x: l.x, y: l.y, w: l.w, h: l.h }, { fill, line, ...(r > 0 ? { rectRadius: r } : {}) });
    }
    for (const k of l.kids) paintLaid(dt, k, colors, refs);
    if (grouped) dt.endGroup();
    return;
  }
  if (n.t === "text") {
    if (!l.lines?.length) return;
    const color = pc(l.color, TX1);
    const face = n.tag === "p" ? MINOR_FONT_REF : MAJOR_FONT_REF;
    const runs: TextRun[] = l.lines.map((text, i) => ({
      text, fontSize: l.pt!, fontFace: face, color, bold: !!l.bold,
      ...(l.parts ? { parts: l.parts[i].map((p) => ({ text: p.text, bold: p.bold, italic: p.italic, color: p.color ? pc(p.color, l.color ?? TX1) : undefined })) } : {}),
    }));
    const spare = l.spare ?? 0;
    const shift = l.textAlign === "center" ? spare / 2 : l.textAlign === "right" ? spare : 0;
    dt.text(runs, { x: l.x + shift, y: l.y, w: l.w - spare, h: l.h }, { align: l.textAlign ?? "left", valign: "top", lineHeight: LAYOUT_LH, joins: l.joins, ...(l.forced ? { forced: true } : {}), ...(l.bullet ? { bullet: l.bullet } : {}), ...(l.oneLine ? { wrap: false } : {}) });
    return;
  }
  if (n.t === "img") { // #856: the Markdown image's crop/letterbox rule (fitImageInBox, R8)
    const fitted = fitImageInBox({ x: l.x, y: l.y, w: l.w, h: l.h }, n.style.fit ?? "contain", n.aspect);
    const geom = n.style.circle ? "ellipse" : (n.style.radius ?? 0) > 0 ? "roundRect" : "rect";
    dt.image?.(n.src, fitted.rect, { srcRect: fitted.srcRect, geom, radius: n.style.radius, alt: n.alt });
    return;
  }
  if (n.t === "svg") { if (l.drawing) paintDrawing(dt, l.drawing, pc); return; } // #856
  if (n.t === "diagram") return; // #1069: drawn by the figure path (layout-block-figures)
  const icon = LUCIDE_ICONS[n.name];
  if (!icon || !dt.path) return;
  const s = l.w / 24; // lucide's 24-unit grid → the icon box
  const segs = scaleSegs(icon.flatMap(svgNodeToSegs), s, l.x, l.y);
  dt.path(segs, { fill: null, line: { color: pc(l.color, ACCENT1), width: 2 * s * 72 }, round: true });
}

/** Paint a ```layout source into `box`. Returns the diagnostics of the same pass. */
export function paintLayoutBlock(dt: DrawTarget, src: string, box: Box, opts: LayoutBlockOpts): LIssue[] {
  const plan = planLayoutBlock(src, box, opts);
  const refs = opts.schemeRefs;
  // A colour taken from a chart is no theme colour, so it is written as it is.
  const token = refs && ((spec: SchemeSpec) => (plan.charted[spec.val] ? applyLum(plan.colors[spec.val], spec.lumMod, spec.lumOff, spec.satMod) : refs.token(spec)));
  paintLaid(dt, plan.laid, plan.colors, token && { token });
  return plan.issues;
}
