/**
 * layout-block-labels.ts — a short label in a column of a fixed width whose word is cut (「打ちやす／さ」「+31／%」): the column is
 * widened until the label stands on one line. Widths are written in px for one text size, and the same block is drawn with
 * larger text on another template. Every column of that width is widened alike, so the rows of a table stay in line; the
 * columns that share the rest give the room. Pure (R2).
 */
import { estTextWidth } from "./draw-target";
import type { Laid } from "./layout-block-flex";
import type { LNode } from "./layout-block-parse";
import { isNumberLabel } from "./layout-block-lines";
import { phraseLines } from "./phrase-break";

const LABEL_CHARS = 10;
const WIDEST = 1.4;
/** Bold text in another typeface may be a little wider than the estimate. */
const SPARE = 1.06;
const JAPANESE = /[ぁ-ヺ一-鿿々]/;

/** Whether `l` is a short label whose lines cut a word. */
export const cutsLabel = (l: Laid): boolean => {
  if (l.node.t !== "text" || (l.lines?.length ?? 0) < 2) return false;
  const { text } = l.node;
  if (isNumberLabel(text)) return true;
  return [...text].length <= LABEL_CHARS && JAPANESE.test(text) && !phraseLines(text, l.w * 72, l.pt!, l.lines!.length, false);
};

/** The fixed widths (inches) whose columns cut a label → the width each needs. */
export function widthsForLabels(root: Laid): Map<number, number> {
  const out = new Map<number, number>();
  const visit = (l: Laid, column?: Laid): void => {
    const own = l.node.t !== "icon" && l.node.style.width !== undefined ? l : column;
    const w = own?.node.style.width;
    if (own && w !== undefined && l.node.t === "text" && cutsLabel(l)) {
      const need = w + (estTextWidth(l.node.text, l.pt!) * SPARE) / 72 - l.w;
      if (need <= w * WIDEST) out.set(w, Math.max(need, out.get(w) ?? 0));
    }
    l.kids.forEach((k) => visit(k, own));
  };
  visit(root);
  return out;
}

/** `root` with those widths. */
export function withWidths<N extends LNode>(root: N, widths: ReadonlyMap<number, number>): N {
  const w = root.t !== "icon" && root.style.width !== undefined ? widths.get(root.style.width) : undefined;
  const node = w ? { ...root, style: { ...root.style, width: w } } : root;
  return node.t === "box" ? { ...node, children: node.children.map((c) => withWidths(c, widths)) } : node;
}
