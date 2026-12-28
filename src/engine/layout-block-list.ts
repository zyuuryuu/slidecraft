/**
 * layout-block-list.ts — a paragraph of a ```layout block that is written as a list line (`・棚を見直す` / `2. 端末を配る`).
 * Its mark hangs left of the text, so a second line starts under the first word, not under the mark. Pure (R2).
 */
import type { LNode, LStyle, TextPart } from "./layout-block-parse";

/** The mark, and how far (inches) the text stands in from it. */
export interface ListMark { mark: string; indent: number }
type TextNode = LNode & { t: "text" };

/** Drawn for `・` too: PowerPoint's own bullet, which its bullet font (Arial) has. */
const BULLET = "•";
const MARK = /^(?:([・•])\s*|(\d{1,2}\.)\s+)(?=\S)/;

/** The runs without the first `n` characters. */
function dropFront(runs: readonly TextPart[], n: number): TextPart[] {
  let left = n;
  return runs.flatMap((r) => {
    const cut = Math.min(left, r.text.length);
    left -= cut;
    return cut === r.text.length ? [] : [{ ...r, text: r.text.slice(cut) }];
  });
}

/** `node` without its list mark, the mark, and the room it takes (em of the text). Only a left-aligned paragraph has one:
 *  in centred text a hanging mark would stand away from its words. */
export function splitListMark(node: TextNode, textAlign: LStyle["textAlign"]): { node: TextNode; mark?: string; em: number } {
  const hit = node.tag === "p" && (textAlign ?? "left") === "left" ? MARK.exec(node.text) : null;
  if (!hit) return { node, em: 0 };
  const n = hit[0].length;
  const mark = hit[1] ? BULLET : hit[2];
  return { node: { ...node, text: node.text.slice(n), ...(node.runs ? { runs: dropFront(node.runs, n) } : {}) }, mark, em: hit[1] ? 1 : 0.6 * mark.length + 0.4 };
}
