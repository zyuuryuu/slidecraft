/**
 * layout-block-cards.ts — #1002: add, delete and reorder the CARDS of a ```layout block, and set how many stand in
 * a row. A card is moved as the characters it is written with, so its inside and everything around it stay exactly
 * as written. Pure (R2).
 */
import { encodeText, parseLayoutBlock, type LNode, type TagSource } from "./layout-block-parse";
import { cardOf, layoutTextFields, type LayoutTextField } from "./layout-block-text";

type Box = LNode & { t: "box" };
interface Card { start: number; end: number; parent: Box }
interface Block { cards: Card[]; tags: TagSource[]; fields: LayoutTextField[] }

/** Fewer than two boxes side by side are not read as cards any more (cardOf). */
export const MIN_CARDS = 2;
export const MAX_COLUMNS = 6;

function read(src: string): Block | null {
  const { root, tags } = parseLayoutBlock(src);
  const fields = layoutTextFields(src);
  if (!fields) return null;
  const number = cardOf(root);
  const parents = new Map<LNode, Box>();
  const walk = (n: Box): void => { for (const c of n.children) { parents.set(c, n); if (c.t === "box") walk(c); } };
  walk(root);
  const cards: Card[] = [];
  // A card's own box is the first tag with its number.
  for (const x of tags) {
    const n = number.get(x.node);
    if (n !== undefined && !cards[n - 1]) cards[n - 1] = { start: x.start, end: x.outerEnd, parent: parents.get(x.node)! };
  }
  return { cards, tags, fields };
}

/** Whether enough cards stay beside it for them to be read as cards. */
const canDelete = (b: Block, card: Card) => b.cards.filter((c) => c.parent === card.parent).length > MIN_CARDS;

/** The columns the cards are laid in; undefined = they are not in one grid. */
function gridOf(b: Block): Box | undefined {
  const parent = b.cards[0]?.parent;
  return parent?.style.display === "grid" && b.cards.every((c) => c.parent === parent) ? parent : undefined;
}

/** How many cards there are, which can be deleted, and how many stand in a row (undefined = not laid in one grid). null = the source
 *  has a tag the parser could not read. */
export function layoutCards(src: string): { count: number; deletable: boolean[]; columns: number | undefined } | null {
  const b = read(src);
  if (!b) return null;
  const grid = gridOf(b);
  return { count: b.cards.length, deletable: b.cards.map((c) => canDelete(b, c)), columns: grid && (grid.style.cols?.length ?? 1) };
}

const splice = (src: string, start: number, end: number, text: string) => src.slice(0, start) + text + src.slice(end);

/** `src` with the cards laid `n` in a row, or null when they are not in one grid that says its columns. */
export function setLayoutColumns(src: string, n: number): string | null {
  const b = read(src);
  const grid = b && gridOf(b);
  const tag = grid && b.tags.find((x) => x.node === grid);
  if (!tag) return null;
  // The last declaration is the one that counts.
  const hit = [...src.slice(tag.start, tag.end).matchAll(/(grid-template-columns\s*:\s*)([^;"']*[^;"'\s])/gi)].pop();
  if (!hit) return null;
  const at = tag.start + hit.index + hit[1].length;
  return splice(src, at, at + hit[2].length, `repeat(${n}, 1fr)`);
}

/** The step numbers, when every card starts with its own place in the row (1, 2, 3 or 01, 02, 03). */
function ordinals(b: Block): LayoutTextField[] | null {
  const firsts = b.cards.map((_, i) => b.fields.find((f) => f.card === i + 1));
  return firsts.length > 0 && firsts.every((f, i) => f && /^\d+$/.test(f.text) && Number(f.text) === i + 1) ? (firsts as LayoutTextField[]) : null;
}

/** Finish a change of `src` into `next`: step numbers stay in order, and cards that all stood in one row still do. */
function settle(before: Block, next: string): string {
  let out = next;
  const steps = ordinals(before);
  const after = read(out)!;
  if (steps) {
    const width = steps[0].text.length;
    for (let i = after.cards.length - 1; i >= 0; i--) {
      const f = after.fields.find((x) => x.card === i + 1)!;
      out = splice(out, f.start, f.end, String(i + 1).padStart(width, "0"));
    }
  }
  const { cols, colIn } = gridOf(before)?.style ?? {};
  const equal = !colIn && cols?.every((c) => c === cols[0]);
  const kids = before.cards[0]?.parent.children.length;
  if (equal && cols!.length === before.cards.length && kids === before.cards.length && after.cards.length !== before.cards.length && after.cards.length <= MAX_COLUMNS) {
    out = setLayoutColumns(out, after.cards.length) ?? out;
  }
  return out;
}

/** Swap card `n` (1-based) with the next / previous one. null = there is none. */
export function moveLayoutCard(src: string, n: number, by: 1 | -1): string | null {
  const b = read(src);
  const [a, c] = [b?.cards[Math.min(n, n + by) - 1], b?.cards[Math.max(n, n + by) - 1]];
  if (!b || !a || !c) return null;
  return settle(b, src.slice(0, a.start) + src.slice(c.start, c.end) + src.slice(a.end, c.start) + src.slice(a.start, a.end) + src.slice(c.end));
}

/** Delete card `n` with what stands between it and its neighbour (white space, an arrow). null = too few would be left. */
export function deleteLayoutCard(src: string, n: number): string | null {
  const b = read(src);
  const card = b?.cards[n - 1];
  if (!b || !card || !canDelete(b, card)) return null;
  const [prev, next] = [b.cards[n - 2], b.cards[n]];
  return settle(b, prev?.parent === card.parent ? splice(src, prev.end, card.end, "") : splice(src, card.start, next.start, ""));
}

/** Add a card after the last one that looks like it, with `text` in place of its words. null = there are no cards. */
export function addLayoutCard(src: string, text: { heading: string; body: string }): string | null {
  const b = read(src);
  if (!b || b.cards.length < MIN_CARDS) return null;
  const last = b.cards.length;
  const [prev, card] = b.cards.slice(-2);
  let copy = src.slice(card.start, card.end);
  const fields = b.fields.filter((f) => f.card === last);
  const step = ordinals(b)?.[last - 1];
  for (let i = fields.length - 1; i >= 0; i--) {
    const f = fields[i];
    if (f === step) continue; // settle() counts on
    const first = i === 0 || fields[i - 1].element !== f.element; // one word per paragraph, not per bold stretch
    copy = splice(copy, f.start - card.start, f.end - card.start, first ? encodeText(f.tag === "p" ? text.body : text.heading) : "");
  }
  return settle(b, splice(src, card.end, card.end, src.slice(prev.end, card.start) + copy));
}
