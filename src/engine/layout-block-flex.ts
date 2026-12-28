/**
 * layout-block-flex.ts — #824 spike: a deliberately SMALL, deterministic flex/grid solver for the
 * ```layout subset (layout-block-parse). No browser, no WASM: the same input gives the same boxes in the
 * app, the HTML export and the MCP server alone.
 *
 * What it implements (and only this): block/column stacks, flex rows with `flex: N` growth and fixed
 * widths, `align-items` (start/center/end/stretch), `justify-content` (start/center/end/space-between),
 * `grid-template-columns` (fr weights, px, or both) with auto row heights, `gap`, `padding`, fixed
 * `width`/`height`. No wrapping rows, no min/max sizes, no absolute positioning (the point: a block can
 * never overlap itself). Text is pre-wrapped by the ONE wrapper (draw-target.wrapToWidth, R8), measured by the
 * theme typeface's own widths (#884, text-measure) so the preview breaks lines where PowerPoint does; a
 * typeface whose widths are not known keeps the shared estimate (estTextWidth).
 *
 * Units: inches; font sizes in pt. Pure logic (R2).
 */
import { estTextWidth, isCjkCode, wrapToWidth } from "./draw-target";
import { faceAdvance } from "./text-measure";
import { splitListMark, type ListMark } from "./layout-block-list";
import { breaksBadly, phraseLines, phrases } from "./phrase-break";
import type { DiagramFonts } from "./diagram-fonts";
import type { SvgDrawing } from "./layout-block-svg";
import type { LNode, LStyle, LIssue, FontStep, ColorRef, TextPart } from "./layout-block-parse";

/** Line pitch as a multiple of the font size — handed to the draw targets as TextOpts.lineHeight. */
export const LAYOUT_LH = 1.25;
/** Smallest readable size; anything below is reported (min-font). */
export const LAYOUT_MIN_PT = 10;

export const STEP_SCALE: Record<FontStep, number> = { small: 0.8, medium: 1, large: 1.25, "x-large": 1.6, "xx-large": 2, "xxx-large": 3, "4em": 4, "5em": 5, "6em": 6 };
const TAG_STEP = { h1: "xx-large", h2: "x-large", h3: "large", p: "medium" } as const;

/** Inherited text properties (CSS inherits color / text-align; size and weight come from the tag). */
interface Inh { color?: ColorRef; textAlign?: LStyle["textAlign"] }

export interface Laid {
  node: LNode;
  x: number; y: number; w: number; h: number; // absolute after place()
  /** max-content width at the width it was laid at (what a non-stretched parent gives it). */
  natW: number;
  kids: Laid[];
  /** text: the pre-wrapped lines, size and resolved inherited style. */
  lines?: string[];
  /** #857: per line, its styled parts (only when the text has styled runs). */
  parts?: TextPart[][];
  /** #881: the source text between consecutive lines (lineJoins). */
  joins?: string[];
  /** The lines end between words, where neither PowerPoint nor the wrapper would: written as line breaks. */
  forced?: boolean;
  pt?: number;
  /** #1117: a hero number on one line — the app that opens the PPTX must not wrap it (a wider substitute font). */
  oneLine?: boolean;
  /** The box is narrower than `w` by this much, so that the last line is not one character. */
  spare?: number;
  /** A list line (`・` / `1.`): its mark, and how far (inches) every line of its text stands in. `lines` are without it. */
  bullet?: ListMark;
  bold?: boolean;
  color?: ColorRef;
  textAlign?: LStyle["textAlign"];
  /** A laid-out `<svg>` (layout-block-svg), set by planLayoutBlock. */
  drawing?: SvgDrawing;
}

export interface LayoutCtx {
  basePt: number;
  /** What every gap and padding is multiplied by (default 1); a block with too much in it is drawn tighter. */
  tight?: number;
  /** The height a chart keeps at least (default FIGURE_MIN_H). */
  chartH?: number;
  issues: LIssue[];
  /** #884: the theme's typefaces (heading for h1–h3, body for p). */
  fonts?: DiagramFonts;
}

/** Room a shrink-to-fit text box keeps past its measured text, so PowerPoint's rounding cannot wrap it. */
export const HUG_SLACK = 1.02;
/** Latin widths are known to 1/1000 em, so a full line can be off by about 0.2%. A line that close to the edge
 *  is broken: a preview with one line too many still leaves the text its room, one too few would not. */
const WIDTH_TOLERANCE = 1.002;

/** #1069: the height a figure needs at least; it takes more where the block has room. */
const FIGURE_MIN_H = 1.4;

/** #1069: whether `node` holds a `<diagram>` that was given no size on this axis. Such a box takes the room that is
 *  left (as with `flex: 1`), so a figure is not squeezed into its smallest size when the author wrote none. */
const wantsRoom = (node: LNode, axis: "width" | "height"): boolean =>
  node.style[axis] === undefined && (node.t === "diagram" || (node.t === "box" && node.children.some((c) => wantsRoom(c, axis))));
/** Whether `node` takes the room left on this axis: a figure with no size, or `width:100%` / `height:100%` (#1117). */
const fills = (node: LNode, axis: "width" | "height"): boolean => !!node.style.full?.[axis] || wantsRoom(node, axis);
const growOf = (node: LNode, axis: "width" | "height"): number => node.style.grow ?? (fills(node, axis) ? 1 : 0);

const padOf = (s: LStyle, tight = 1) => (s.pad ?? [0, 0, 0, 0]).map((v) => v * tight);

/** #1217: whether a parent that stretches its children stretches this one: as in CSS, not one that says its height. */
const stretches = (node: LNode): boolean => node.style.height === undefined;

/** The widths of a grid's columns: the px ones as written, the fr ones share what is left. */
function columnWidths(st: LStyle, room: number): number[] {
  const cols = st.cols ?? [1], fixed = cols.map((_, i) => st.colIn?.[i]);
  const share = Math.max(room - fixed.reduce<number>((a, w) => a + (w ?? 0), 0), 0);
  const sum = cols.reduce((a, f, i) => a + (fixed[i] === undefined ? f : 0), 0);
  return cols.map((f, i) => fixed[i] ?? (share * f) / sum);
}

/** A drawing without a height of its own is as tall as its aspect asks; where that is more than the column has, the
 *  drawings give up the difference (they keep their aspect inside the box). Returns the heights to force. */
function squeezeDrawings(nodes: readonly LNode[], laid: readonly Laid[], over: number): Array<number | undefined> {
  const free = nodes.map((n, i) => (n.t === "svg" && n.style.height === undefined ? laid[i].h : 0));
  const sum = free.reduce((a, b) => a + b, 0);
  const keep = sum > 0 ? Math.max((sum - over) / sum, 0) : 0;
  return free.map((h) => (h > 0 && h * keep >= Math.min(h, SVG_MIN_H) ? h * keep : undefined));
}
/** Below this height (inches) a drawing is not squeezed further: the overflow is reported. */
const SVG_MIN_H = 1;

/** Where each wrapped line starts in the source text. Lines are in-order substrings of the text
 *  (wrapToWidth only drops the spaces it breaks at), so each is found from where the previous one ended. */
function lineStarts(full: string, lines: readonly string[]): number[] {
  let cur = 0;
  return lines.map((line) => {
    const at = full.indexOf(line, cur);
    const s0 = at < 0 ? cur : at;
    cur = s0 + line.length;
    return s0;
  });
}

/** #881: the source text between consecutive lines — the space a wrap dropped, or "" (CJK). A target
 *  that wraps by itself (PPTX) joins the lines back into one paragraph with these. */
export function lineJoins(full: string, lines: readonly string[]): string[] {
  const st = lineStarts(full, lines);
  return lines.slice(0, -1).map((l, i) => full.slice(st[i] + l.length, st[i + 1]));
}

/** #1059: the first number / word of a laid text that its lines cut in two ("1.／2／%"), or undefined. Two lines
 *  with nothing dropped between them, neither side CJK, are one token wider than the box; a break after a hyphen
 *  inside a word is an ordinary one (wrapToWidth). */
export function brokenWord(l: Laid): string | undefined {
  const lines = l.lines ?? [];
  const solid = (c: string) => c !== "" && c !== " " && !isCjkCode(c.charCodeAt(0));
  const cutAfter = (i: number) => {
    const a = lines[i]?.slice(-1) ?? "", b = lines[i + 1]?.slice(0, 1) ?? "";
    return l.joins?.[i] === "" && solid(a) && solid(b) && /[0-9A-Za-z]/.test(a + b) && !(a === "-" && /[A-Za-z]/.test(b));
  };
  const from = lines.findIndex((_, i) => cutAfter(i));
  if (from < 0) return undefined;
  let to = from + 1;
  while (cutAfter(to)) to++;
  return lines.slice(from, to + 1).join("／").slice(0, 40);
}

/** #857: cut the styled runs at the wrapped lines' boundaries. */
export function splitParts(full: string, lines: readonly string[], runs: readonly TextPart[]): TextPart[][] {
  const ranges: Array<[number, number, TextPart]> = [];
  let pos = 0;
  for (const r of runs) { ranges.push([pos, pos + r.text.length, r]); pos += r.text.length; }
  const st = lineStarts(full, lines);
  return lines.map((line, i) => {
    const s0 = st[i], e0 = s0 + line.length;
    const parts: TextPart[] = [];
    for (const [a, b, r] of ranges) {
      const x = Math.max(a, s0), y = Math.min(b, e0);
      if (x < y) parts.push({ ...r, text: full.slice(x, y) });
    }
    return parts;
  });
}

/** #884: the width (em) of the character at an index of a text node, by its typeface and weight there. */
function nodeEm(node: LNode & { t: "text" }, bold: boolean, fonts: DiagramFonts | undefined) {
  const face = node.tag === "p" ? fonts?.body : fonts?.heading;
  const regular = faceAdvance(face), heavy = faceAdvance(face, true);
  if (!regular || !heavy) return undefined;
  const ends: Array<[number, boolean]> = [];
  let pos = 0;
  for (const r of node.runs ?? []) ends.push([(pos += r.text.length), r.bold ?? bold]);
  return (ch: string, index: number) => {
    const em = ((ends.find(([end]) => index < end)?.[1] ?? bold) ? heavy : regular)(ch);
    return isCjkCode(ch.charCodeAt(0)) ? em : em * WIDTH_TOLERANCE;
  };
}

/** #1117: a hero step (above xx-large) keeps its number on one line: it gives up size, down to xx-large, where the
 *  template's body text is larger or the column narrower than the author had in mind. */
function fitHero(basePt: number, scale: number, oneLine: (pt: number) => boolean): number {
  if (scale < 1) return Math.max(basePt * scale, Math.min(basePt, LAYOUT_MIN_PT)); // `small` stays readable
  const asked = basePt * scale, floor = basePt * STEP_SCALE["xx-large"];
  if (asked <= floor || oneLine(asked)) return asked;
  let pt = Math.floor(asked * 2) / 2;
  while (pt > floor && !oneLine(pt)) pt -= 0.5;
  return Math.max(pt, floor);
}

const MAX_FORCED_LINES = 3; // a longer text is left to reflow when it is edited
const JAPANESE = /[ぁ-ヺ一-鿿々]/;
/** The last line is one whole word of two characters or more. */
const endsWithWord = (text: string, lines: readonly string[]) => {
  const last = lines[lines.length - 1].trim();
  return [...last].length > 1 && phrases(text).pop()?.trim() === last;
};
/** A short Japanese text whose lines would cut a word (「手配す／る」) or leave one or two characters alone: as many lines,
 *  ended between words (phrase-break). undefined = the wrapped lines read well, or no such lines fit. */
function wholeWords(text: string, wrapped: readonly string[], maxPt: number, pt: number): string[] | undefined {
  if (wrapped.length < 2 || wrapped.length > MAX_FORCED_LINES || !JAPANESE.test(text) || !breaksBadly(text, wrapped)) return undefined;
  // A last line of one whole word (「先行拠点から／応援」) is fine in a card: a shorter first line would look worse.
  if (endsWithWord(text, wrapped) && !breaksBadly(text.slice(0, text.lastIndexOf(wrapped[wrapped.length - 1].trim())), wrapped.slice(0, -1))) return undefined;
  const lines = phraseLines(text, maxPt, pt, wrapped.length, false)?.map((l) => l.trim());
  return lines && lines.length > 1 && lines.every(Boolean) ? lines : undefined;
}

const LAST_LINE_MIN = 3; // characters
const LAST_LINE_GIVE = 0.15; // the most a line gives up for that

/** For a text `wholeWords` leaves alone: how much narrower (pt) the lines are to break so that the last one is not left
 *  with one or two characters. PowerPoint still wraps it, so an edited text reflows. */
function spareForLastLine(lines: readonly string[], maxPt: number, pt: number, wrap: (narrower: number) => string[]): number {
  const short = (l: readonly string[]) => [...l[l.length - 1]].length < LAST_LINE_MIN;
  if (lines.length < 2 || !short(lines) || !isCjkCode(lines[lines.length - 1].charCodeAt(0))) return 0;
  for (let less = pt / 2; less <= maxPt * LAST_LINE_GIVE; less += pt / 2) {
    const next = wrap(less);
    if (next.length > lines.length) return 0;
    if (!short(next)) return less;
  }
  return 0;
}

function layText(written: LNode & { t: "text" }, availW: number, ctx: LayoutCtx, inh: Inh): Laid {
  const w = written.style.width ?? availW; // the box the text is drawn (and PowerPoint wraps) in
  const textAlign = written.style.textAlign ?? inh.textAlign;
  const { node, mark, em: markEm } = splitListMark(written, textAlign);
  const indent = (markEm * ctx.basePt * STEP_SCALE[written.style.size ?? TAG_STEP[written.tag]]) / 72;
  const maxPt = Math.max((w - indent) * 72, 1); // wrap width in pt (estTextWidth is unit-agnostic)
  const bold = node.style.bold ?? node.tag !== "p";
  const em = nodeEm(node, bold, ctx.fonts);
  const wrap = (size: number, less = 0) => wrapToWidth(node.text, maxPt - less, size, { em });
  const pt = fitHero(ctx.basePt, STEP_SCALE[node.style.size ?? TAG_STEP[node.tag]], (size) => wrap(size).length <= 1);
  const wrapped = node.text ? wrap(pt) : [];
  const whole = wholeWords(node.text, wrapped, maxPt, pt);
  const spare = whole || !wrapped.length || endsWithWord(node.text, wrapped) ? 0 : spareForLastLine(wrapped, maxPt, pt, (less) => wrap(pt, less));
  const lines = whole ?? (spare ? wrap(pt, spare) : wrapped);
  const starts = em ? lineStarts(node.text, lines) : [];
  // The box a non-stretched parent gives the text: never narrower than the shared estimate, nor than the real text.
  const lineW = (l: string, i: number) => Math.max(estTextWidth(l, pt), em ? HUG_SLACK * pt * [...l].reduce((a, c, k) => a + em(c, starts[i] + k), 0) : 0);
  const natW = spare ? w : Math.min(w, indent + Math.max(0, ...lines.map(lineW)) / 72);
  const h = node.style.height ?? (lines.length * pt * LAYOUT_LH) / 72;
  if (pt < LAYOUT_MIN_PT) ctx.issues.push({ code: "min-font", message: `文字が小さすぎます（${pt.toFixed(1)}pt < ${LAYOUT_MIN_PT}pt）: ${node.text.slice(0, 20)}` });
  return {
    node: written, x: 0, y: 0, w, h, natW: node.style.width ?? natW, kids: [], ...(mark ? { bullet: { mark, indent } } : {}), lines, pt, joins: lineJoins(node.text, lines), ...(whole ? { forced: true } : {}), ...(spare ? { spare: spare / 72 } : {}), ...(node.runs ? { parts: splitParts(node.text, lines, node.runs) } : {}),
    bold, ...(pt > ctx.basePt * STEP_SCALE["xx-large"] && lines.length === 1 ? { oneLine: true } : {}),
    color: node.style.color ?? inh.color, textAlign,
  };
}

function layIcon(node: LNode & { t: "icon" }, ctx: LayoutCtx, inh: Inh): Laid {
  const s = node.style.width ?? node.style.height ?? (ctx.basePt * 1.8) / 72;
  return { node, x: 0, y: 0, w: s, h: s, natW: s, kids: [], color: node.style.color ?? inh.color };
}

/** Lay `node` at width `availW` (and, when given, a forced outer height — stretch / grow). Children are
 *  positioned relative to this node's top-left; place() makes them absolute. */
export function lay(node: LNode, availW: number, ctx: LayoutCtx, inh: Inh = {}, forcedH?: number): Laid {
  if (node.t === "text") { const l = layText(node, availW, ctx, inh); if (forcedH !== undefined) l.h = Math.max(l.h, forcedH); return l; }
  if (node.t === "icon") return layIcon(node, ctx, inh);
  if (node.t === "img" || node.t === "svg") { // #856: a box of the given width; height from the style, the stretch, or the aspect
    const aspect = node.t === "svg" ? node.vb[2] / node.vb[3] : node.aspect ?? 16 / 9;
    const w = node.style.width ?? availW;
    return { node, x: 0, y: 0, w, h: node.style.height ?? forcedH ?? w / aspect, natW: w, kids: [] };
  }
  if (node.t === "diagram") {
    const w = node.style.width ?? availW;
    return { node, x: 0, y: 0, w, h: node.style.height ?? forcedH ?? (/^\s*type:\s*(xychart|pie)\b/m.test(node.yaml) ? ctx.chartH : undefined) ?? FIGURE_MIN_H, natW: w, kids: [] };
  }
  const st = node.style;
  const [pt, pr, pb, pl] = padOf(st, ctx.tight);
  const w = st.width ?? availW;
  const cw = Math.max(w - pl - pr, 0);
  const gap = (st.gap ?? 0) * (ctx.tight ?? 1);
  const childInh: Inh = { color: st.color ?? inh.color, textAlign: st.textAlign ?? inh.textAlign };
  const outerH = forcedH ?? st.height;
  const innerH = outerH !== undefined ? Math.max(outerH - pt - pb, 0) : undefined;
  let kids: Laid[];
  let contentH: number;
  let natInner: number;

  if (st.display === "grid") {
    const cols = st.cols ?? [1];
    const room = cw - gap * (cols.length - 1), colW = columnWidths(st, room);
    const wide = colW.reduce((a, b) => a + b, 0) - room;
    if (wide > 1e-6) ctx.issues.push({ code: "overflow", message: `横並びの要素が枠の幅に収まりません（${wide.toFixed(2)}in はみ出し）` });
    kids = [];
    let y = 0;
    const rows = Array.from({ length: Math.ceil(node.children.length / cols.length) }, (_, r) => node.children.slice(r * cols.length, (r + 1) * cols.length));
    const firsts = rows.map((row) => row.map((c, i) => lay(c, colW[i], ctx, childInh)));
    const heights = firsts.map((first) => Math.max(...first.map((k) => k.h)));
    const roomy = rows.map((row) => row.some((c) => fills(c, "height"))); // #1069: these rows share the height left; with none, all do (#1117, as in CSS)
    const sharing = roomy.some(Boolean) ? roomy.filter(Boolean).length : rows.length;
    const spare = innerH === undefined ? 0 : Math.max(0, innerH - heights.reduce((a, b) => a + b, 0) - gap * Math.max(0, rows.length - 1));
    for (const [r, row] of rows.entries()) {
      const first = firsts[r];
      const rowH = heights[r] + (roomy[r] || sharing === rows.length ? spare / sharing : 0);
      let x = 0;
      row.forEach((c, i) => {
        const k = (!stretches(c) || (st.align && st.align !== "stretch")) && !fills(c, "height") ? first[i] : lay(c, colW[i], ctx, childInh, rowH);
        k.x = x + (st.align === "center" ? (colW[i] - k.w) / 2 : st.align === "end" ? colW[i] - k.w : 0);
        k.y = y + (st.align === "center" ? (rowH - k.h) / 2 : st.align === "end" ? rowH - k.h : 0);
        kids.push(k);
        x += colW[i] + gap;
      });
      y += rowH + gap;
    }
    contentH = Math.max(0, y - gap);
    natInner = cw;
  } else if (st.display === "flex" && (st.dir ?? "row") === "row") {
    const n = node.children.length;
    const gaps = gap * Math.max(0, n - 1);
    const probe = node.children.map((c) => lay(c, cw, ctx, childInh));
    const fixed = probe.map((p, i) => (growOf(node.children[i], "width") > 0 ? 0 : node.children[i].style.width ?? p.natW));
    const growSum = node.children.reduce((a, c) => a + growOf(c, "width"), 0);
    const free = cw - gaps - fixed.reduce((a, b) => a + b, 0);
    if (free < -1e-6) ctx.issues.push({ code: "overflow", message: `横並びの要素が枠の幅に収まりません（${(-free).toFixed(2)}in はみ出し）` });
    const widths = node.children.map((c, i) => (growSum > 0 && growOf(c, "width") > 0 ? (Math.max(free, 0) * growOf(c, "width")) / growSum : fixed[i]));
    const first = node.children.map((c, i) => lay(c, widths[i], ctx, childInh));
    const lineH = Math.max(innerH ?? 0, ...first.map((k) => k.h), 0);
    const used = widths.reduce((a, b) => a + b, 0) + gaps;
    const slack = growSum > 0 ? 0 : Math.max(cw - used, 0);
    let x = st.justify === "center" ? slack / 2 : st.justify === "end" ? slack : 0;
    const between = st.justify === "space-between" && n > 1 ? slack / (n - 1) : 0;
    const align = st.align ?? "stretch";
    kids = node.children.map((c, i) => {
      const k = (align === "stretch" && stretches(c)) || fills(c, "height") ? lay(c, widths[i], ctx, childInh, lineH) : first[i];
      k.x = x;
      k.y = align === "center" ? (lineH - k.h) / 2 : align === "end" ? lineH - k.h : 0;
      x += widths[i] + gap + between;
      return k;
    });
    contentH = lineH;
    natInner = Math.min(cw, used);
  } else { // column flex / block
    const align = st.align ?? "stretch";
    let first = node.children.map((c) => lay(c, cw, ctx, childInh));
    const gaps = gap * Math.max(0, node.children.length - 1);
    let sumH = first.reduce((a, k) => a + k.h, 0) + gaps;
    const growSum = node.children.reduce((a, c) => a + growOf(c, "height"), 0);
    const squeezed = innerH !== undefined && sumH > innerH ? squeezeDrawings(node.children, first, sumH - innerH) : [];
    if (squeezed.some((h) => h !== undefined)) {
      first = first.map((k, i) => (squeezed[i] === undefined ? k : lay(node.children[i], cw, ctx, childInh, squeezed[i])));
      sumH = first.reduce((a, k) => a + k.h, 0) + gaps;
    }
    if (innerH !== undefined && innerH > sumH && growSum > 0) {
      const extra = innerH - sumH;
      first = node.children.map((c, i) => (growOf(c, "height") > 0 ? lay(c, cw, ctx, childInh, first[i].h + (extra * growOf(c, "height")) / growSum) : first[i]));
      sumH = innerH;
    }
    const slack = innerH !== undefined ? Math.max(innerH - sumH, 0) : 0;
    const n = node.children.length;
    let y = st.justify === "center" ? slack / 2 : st.justify === "end" ? slack : 0;
    const between = st.justify === "space-between" && n > 1 ? slack / (n - 1) : 0;
    kids = first.map((k, i) => {
      const fit = align === "stretch" || squeezed[i] !== undefined ? k : lay(node.children[i], node.children[i].style.full?.width ? cw : Math.min(k.natW, cw), ctx, childInh);
      fit.x = align === "center" ? (cw - fit.w) / 2 : align === "end" ? cw - fit.w : 0;
      fit.y = y;
      y += fit.h + gap + between;
      return fit;
    });
    contentH = sumH;
    natInner = Math.max(0, ...first.map((k) => k.natW));
  }

  for (const k of kids) { k.x += pl; k.y += pt; }
  const h = Math.max(outerH ?? 0, contentH + pt + pb);
  if (innerH !== undefined && contentH > innerH + 1e-6) {
    ctx.issues.push({ code: "overflow", message: `中身が枠の高さに収まりません（${(contentH - innerH).toFixed(2)}in はみ出し）` });
  }
  return { node, x: 0, y: 0, w, h, natW: st.width ?? natInner + pl + pr, kids };
}

/** Make every box absolute (origin = the bound placeholder's top-left). */
export function place(l: Laid, ox: number, oy: number): Laid {
  l.x += ox; l.y += oy;
  for (const k of l.kids) place(k, l.x, l.y);
  return l;
}

/** The steps a block with too much in it is tightened by, and the smallest body text (pt) they may lead to. */
const TIGHTEN = [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4];
const TIGHT_MIN_PT = 11;
/** Gaps stop here; on a template with very large text (28pt) only the text goes on getting smaller. */
const TIGHT_MIN_GAP = 0.7;
/** The height (inches) a chart is kept at while the text around it can still give way, and how far it does. */
const CHART_GOOD_H = 2.2;
const CHART_STEPS = 3;

const holdsChart = (n: LNode): boolean => (n.t === "diagram" && /^\s*type:\s*(xychart|pie)\b/m.test(n.yaml)) || (n.t === "box" && n.children.some(holdsChart));

/** Lay the whole block into `box` (the bound placeholder rect). What does not fit is drawn with smaller text AND
 *  smaller gaps, by one factor (gaps down to 70%), so the block keeps its proportions; a chart keeps its height first. What still does
 *  not fit at the floor is reported. `basePt` = the body text it was laid out with. */
export function layoutBlock(root: LNode & { t: "box" }, box: { x: number; y: number; w: number; h: number }, ctx: LayoutCtx): Laid & { basePt: number } {
  const only = root.children.length === 1 ? root.children[0] : undefined;
  // A drawing that is the whole block stands in the middle of the box, as a diagram of its own does.
  const solo = only?.t === "svg" && only.style.width === undefined && only.style.height === undefined;
  const node = solo ? { ...root, style: { ...root.style, justify: "center" as const } } : root;
  const tryAt = (k: number, chartH?: number) => {
    const own: LayoutCtx = { ...ctx, basePt: ctx.basePt * k, tight: Math.max(k, TIGHT_MIN_GAP), chartH, issues: [] };
    const laid = lay(node, box.w, own, {}, box.h);
    return { laid, basePt: own.basePt, issues: own.issues, over: own.issues.some((i) => i.code === "overflow") };
  };
  const steps = [1, ...TIGHTEN.filter((k) => ctx.basePt * k >= Math.min(TIGHT_MIN_PT, ctx.basePt))];
  const first = (ks: readonly number[], chartH?: number) => {
    for (const k of ks) { const t = tryAt(k, chartH); if (!t.over) return t; }
    return undefined;
  };
  const best = (holdsChart(root) ? first(steps.slice(0, CHART_STEPS + 1), CHART_GOOD_H) : undefined) ?? first(steps) ?? tryAt(steps[steps.length - 1]);
  ctx.issues.push(...best.issues);
  return { ...place(best.laid, box.x, box.y), basePt: best.basePt };
}
