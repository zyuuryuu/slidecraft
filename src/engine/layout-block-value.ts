/**
 * layout-block-value.ts — the big number of a card in a ```layout block: what counts as one, and when its lines part it
 * from its unit. Pure (R2).
 */
import { isCjkCode } from "./draw-target";
import type { Laid } from "./layout-block-flex";
import type { LNode } from "./layout-block-parse";

/** A heading that is a value, not a sentence: "144 億円", "−65,480 億円", "2027 年 4 月 20 日", "年 0.4 億円". */
export const isValue = (node: LNode & { t: "text" }): boolean =>
  node.tag !== "p" && node.text.length <= 16 && /\d/.test(node.text) && !/[ぁ-んァ-ヴ]{2}/.test(node.text) && [...node.text].filter((c) => isCjkCode(c.charCodeAt(0))).length <= 6;

/** A value whose lines part it from its unit or in the middle of it ("144 億／円"), with where; `soft` = it broke at a space. */
export function brokenValue(l: Laid): { text: string; soft: boolean } | undefined {
  if (l.node.t !== "text" || !isValue(l.node) || (l.lines?.length ?? 0) < 2) return undefined;
  return { text: l.lines!.join("／"), soft: !l.joins?.some((j) => j === "") };
}

/** Another app sets a heading up to this much wider (a substitute font): a value this close to its box would wrap there
 *  and run into the line below, so it is written as a line that does not wrap. */
export const VALUE_SPARE = 1.1;
