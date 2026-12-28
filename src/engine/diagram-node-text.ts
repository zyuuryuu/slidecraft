/**
 * diagram-node-text.ts — the size and the box of the text in a box-and-line figure's nodes (#1097).
 *
 * The layout engine shrinks a figure until its boxes and gaps fit, and the text shrank by the same factor although
 * most boxes have room to spare: seven steps in a row came out at 5pt in boxes that hold 11pt. `nodeTextScale` is the
 * factor by which the painter may enlarge all node texts of a figure so that they still fit their boxes, up to a size
 * that suits the slide. Boxes and lines stay where the layout put them (R5).
 *
 * The painter draws by it and diagramNodeShrink reads it, so the "too small" diagnostic speaks about the drawn text (R8).
 * Pure (R2).
 */
import type { Node, NodeStyle } from "./schema";
import type { NodePosition } from "./layout-engine";
import { estTextWidth, scaledFontSize, wrapToWidth, type Box } from "./draw-target";
import { NODE_TEXT_PT, TEXT_LINE_EM } from "./figure-text";
import { normalizeIconName } from "./icon-catalog";

type FontStyle = Pick<NodeStyle, "font_size">;

/** Kept free on each side of a text: a share of the box, so a label never runs from edge to edge. */
const SIDE_PAD = 0.07;
/** An icon takes at most this share of its box, so that the name beside it has room. */
const ICON_SHARE = 0.18;
const MAX_LINES = 3;
/** A longer run of katakana is a compound: better broken than set small. */
const WORD = 10;
/** One line is preferred while it reaches this size on the slide; otherwise a label may break into lines. */
const ONE_LINE_PT = 14;
/** Breaking the labels has to gain at least this much. */
const WRAP_GAIN = 1.15;
const STEP = 1.04;

export const isStateMarker = (node: Node): boolean => node.shape === "start" || node.shape === "end";
const isClassBox = (node: Node): boolean => node.shape === "class" || node.shape === "entity";

/** A number with a short unit ("−12%", "1,200万円", "▲3"): what the box is there to show, not a note on its name. */
export const isFigure = (sublabel: string): boolean => /^[\s+\-−±▲△▼↑↓¥$€約]*\d[\d.,]*\s*[^\s\d]{0,4}$/.test(sublabel);
const FIGURE_SIZE = 1.25; // of the name

/** The three text sizes of a node before enlargement: its name, the line above it (small, but a number is larger than
 *  the name), a class member. */
export function nodeFonts(node: Pick<Node, "sublabel">, style: FontStyle, layoutScale: number): { name: number; sub: number; member: number } {
  const name = scaledFontSize(style.font_size, layoutScale);
  return {
    name,
    sub: isFigure(node.sublabel ?? "") ? name * FIGURE_SIZE : scaledFontSize(Math.max(style.font_size - 3, 7), layoutScale),
    member: scaledFontSize(Math.max(style.font_size - 2, 7), layoutScale),
  };
}

/** Where a node's icon and label go: the icon at the left, the label beside it; without an icon the whole box. */
export function nodeLabelBox(node: Node, pos: Box): { box: Box; icon?: { name: string; x: number; size: number } } {
  const name = normalizeIconName(node.icon);
  if (!name) return { box: { x: pos.x, y: pos.y, w: pos.w, h: pos.h } };
  const size = Math.min(pos.h - 0.16, 0.55, pos.w * ICON_SHARE);
  const x = pos.x + 0.08;
  return { box: { x: x + size + 0.06, y: pos.y, w: Math.max(0.3, pos.w - (size + 0.2)), h: pos.h }, icon: { name, x, size } };
}

/** Height of the name compartment of a class / entity box. */
export const classNameH = (node: Node, h: number): number =>
  ((node.attributes?.length ?? 0) + (node.methods?.length ?? 0) > 0 ? Math.min(0.4, h * 0.4) : h);

/** The width (inches) a text block of height `h` may have inside the shape. */
function innerWidth(node: Node, box: Box, h: number): number {
  const free = Math.max(0, 1 - h / box.h);
  switch (node.shape) {
    case "diamond": return box.w * free;
    case "circle": case "oval": return box.w * Math.sqrt(Math.max(0, 1 - (h / box.h) ** 2));
    case "hexagon": case "parallelogram": return box.w - 2 * Math.min(box.w * 0.25, box.h * 0.5);
    case "stadium": return box.w - box.h * 0.6;
    default: return normalizeIconName(node.icon) ? box.w : box.w * (1 - 2 * SIDE_PAD); // beside an icon the box has its margins
  }
}
const innerHeight = (node: Node, box: Box): number => box.h * (node.shape === "cylinder" ? 0.6 : 0.92);

const lineH = (pt: number): number => (pt * TEXT_LINE_EM) / 72;
const widthOf = (text: string, pt: number): number => estTextWidth(text, pt) / 72;

/** What a break must not cut: Latin words, a number and the character after it ("14日"), and katakana words of up to
 *  WORD characters. */
const uncut = (label: string): string[] =>
  label.match(/[\d.,]+[^ -~]|[\x21-\x7e]+|[ァ-ヶー]+/g)?.filter((s) => s.length <= WORD || /^[\x21-\x7e]/.test(s)) ?? [];
/** A label that breaks badly at the full width may break well in a slightly narrower box. */
const NARROWER = [1, 0.92, 0.84, 0.76];

/** What the writer's own spaces separate; a number stays with the word after it ("600 台"). */
const partsOf = (label: string): string[] => label.trim().match(/(?:[\d.,]+\s+)*\S+/g) ?? [];

/** The parts in lines of at most `width` (inches); undefined when one is longer. */
function atSpaces(parts: readonly string[], width: number, pt: number): string[] | undefined {
  const lines: string[] = [];
  for (const part of parts) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${part}` : part;
    if (widthOf(part, pt) > width) return undefined;
    if (lines.length && widthOf(joined, pt) <= width) lines[lines.length - 1] = joined;
    else lines.push(part);
  }
  return lines;
}

/** A label in at most MAX_LINES lines at `pt`, and the width it was broken at. The writer's own spaces are the places to
 *  break; a label without any (or with a part of more than WORD characters) breaks between characters, unless that
 *  would cut a word or leave a single character on the last line. Undefined when it does not
 *  fit; without `lines`, the target breaks the text at `w` itself, so that it stays one paragraph in the PPTX. */
function broken(node: Node, box: Box, pt: number): { w: number; lines?: string[] } | undefined {
  const parts = partsOf(node.label);
  const spaced = parts.length > 1 && parts.every((s) => s.length <= WORD || /^[\x21-\x7e]+$/.test(s));
  for (let n = 2; n <= MAX_LINES; n++) {
    const h = n * lineH(pt);
    if (h > innerHeight(node, box)) return undefined;
    const w = innerWidth(node, box, h);
    if (w * 72 < 2 * pt) continue;
    if (spaced) {
      const lines = atSpaces(parts, w, pt);
      if (lines && lines.length <= n) return { w, lines };
      continue;
    }
    const good = NARROWER.map((k) => k * w).find((narrow) => {
      const lines = wrapToWidth(node.label, narrow * 72 - 2, pt);
      return lines.length <= n && [...lines[lines.length - 1]].length > 1 && uncut(node.label).every((s) => lines.some((l) => l.includes(s)));
    });
    if (good) return { w: good };
  }
  return undefined;
}

/** The width of one line inside the shape. In a diamond the corners of the text must not touch the sides. */
const lineWidth = (node: Node, box: Box, pt: number): number =>
  (node.shape === "diamond" ? innerWidth(node, box, lineH(pt)) - box.w * SIDE_PAD : innerWidth(node, box, 0));

const oneLine = (node: Node, box: Box, pt: number): boolean =>
  lineH(pt) <= innerHeight(node, box) && widthOf(node.label, pt) <= lineWidth(node, box, pt);

/** Do the node's texts fit at `k` times their size? `wrap` = its label may break into lines. */
function fits(node: Node, pos: Box, fonts: ReturnType<typeof nodeFonts>, k: number, wrap: boolean): boolean {
  if (isClassBox(node)) {
    const members = [...(node.attributes ?? []), ...(node.methods ?? [])];
    const nameH = classNameH(node, pos.h);
    return lineH(fonts.name * k) <= nameH && widthOf(node.label, fonts.name * k) <= pos.w * (1 - 2 * SIDE_PAD)
      && members.length * lineH(fonts.member * k) <= pos.h - nameH - 0.08 * (node.methods?.length && node.attributes?.length ? 2 : 1) + 0.01
      && members.every((m) => widthOf(m, fonts.member * k) <= pos.w - 0.16);
  }
  const { box } = nodeLabelBox(node, pos);
  if (node.sublabel) {
    const h = lineH(fonts.name * k) + lineH(fonts.sub * k);
    return h <= innerHeight(node, box) && Math.max(widthOf(node.label, fonts.name * k), widthOf(node.sublabel, fonts.sub * k)) <= innerWidth(node, box, 0);
  }
  return oneLine(node, box, fonts.name * k) || (wrap && !!broken(node, box, fonts.name * k));
}

/**
 * How many times larger than laid out all node texts of a figure are drawn (≥ 1): the most that every label which fits
 * its box today still fits, and at most `maxPt` on the slide.
 * @param drawScale what the figure is scaled by after the layout (the region fit), 1 on the full slide.
 */
export function nodeTextScale(
  nodes: readonly Node[], positions: readonly NodePosition[], styleOf: (node: Node) => FontStyle, drawScale: number, maxPt = NODE_TEXT_PT,
): number {
  const at = new Map(positions.map((p) => [p.nodeId, p]));
  const items = nodes.flatMap((node) => {
    const pos = at.get(node.id);
    return pos && node.label.trim() && !isStateMarker(node) ? [{ node, pos, fonts: nodeFonts(node, styleOf(node), pos.scale) }] : [];
  });
  if (items.length === 0) return 1;
  const largest = Math.max(...items.map((i) => i.fonts.name));
  const most = maxPt / (largest * drawScale);
  const best = (wrap: boolean): number => {
    // one label that is too long already must not hold back the others: nodeTextFit gives it a size of its own
    const held = items.filter((i) => fits(i.node, i.pos, i.fonts, 1, wrap));
    if (held.length === 0) return 1;
    for (let k = most; k > 1; k /= STEP) if (held.every((i) => fits(i.node, i.pos, i.fonts, k, wrap))) return k;
    return 1;
  };
  const single = best(false);
  if (single * largest * drawScale >= Math.min(ONE_LINE_PT, maxPt) - 0.01) return single;
  const wrapped = best(true);
  const breaksAnyway = items.some((i) => !fits(i.node, i.pos, i.fonts, 1, false) && fits(i.node, i.pos, i.fonts, 1, true));
  return wrapped >= single * (breaksAnyway ? 1 : WRAP_GAIN) ? wrapped : single;
}

/** The label of a plain node at `size`: on one line, or in the lines it breaks into, in a box of its own; a label too long
 *  for either gets the size at which it fits broken, when that is larger than one line shrunk to the box. */
export function nodeTextFit(node: Node, box: Box, size: number): { pt: number; box: Box; lines: string[]; wrap: boolean } {
  const pt = Math.min(size, (innerHeight(node, box) * 72) / 1.2); // never taller than the box, whatever the others reach
  const asOne = { pt, box, lines: [node.label], wrap: false };
  if (widthOf(node.label, pt) <= lineWidth(node, box, pt)) return asOne;
  let shrunk = Math.min(pt, (pt * box.w) / widthOf(node.label, pt));
  if (node.shape === "diamond") while (shrunk > 1 && widthOf(node.label, shrunk) > lineWidth(node, box, shrunk)) shrunk /= STEP; // its sides close in
  for (let p = pt; p > shrunk * 1.02; p /= STEP) {
    const b = broken(node, box, p);
    if (!b) continue;
    const x = normalizeIconName(node.icon) ? box.x : box.x + (box.w - b.w) / 2;
    return { pt: p, lines: b.lines ?? [node.label], wrap: !b.lines, box: { x, y: box.y, w: b.w, h: box.h } };
  }
  return node.shape === "diamond" ? { ...asOne, pt: shrunk } : asOne;
}
