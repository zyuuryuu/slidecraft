/**
 * layout-block-text.ts — #993: edit the TEXT of a ```layout block in place. There is no writer that turns the
 * tree back into source: each field knows which characters of the source it is (parseLayoutBlock's `texts`),
 * and an edit replaces only those, so everything else stays exactly as written. Pure (R2).
 */
import { decodeText, encodeText, isEditable, parseLayoutBlock, type LNode } from "./layout-block-parse";

export interface LayoutTextField {
  /** Its characters in the source. */
  start: number;
  end: number;
  text: string;
  /** "text" = the `<text>` of a drawing. */
  tag: "h1" | "h2" | "h3" | "p" | "text";
  /** Which heading/paragraph it belongs to: one with bold or coloured words has a field per stretch. */
  element: number;
  bold?: boolean;
  italic?: boolean;
  /** 1-based card it sits in; undefined = beside the cards (a title above them, a note below). */
  card?: number;
}

type Box = LNode & { t: "box" };

/** Which card each text node is in. Cards = the sibling boxes that each hold a heading (any text when the
 *  block has no heading), at the innermost level: two rows of two cards are four cards. */
export function cardOf(root: Box): Map<LNode, number> {
  const some = (n: LNode, test: (x: LNode) => boolean): boolean => test(n) || (n.t === "box" && n.children.some((c) => some(c, test)));
  const anyHeading = some(root, (n) => n.t === "text" && n.tag !== "p");
  const isCard = (n: LNode) => n.t === "box" && some(n, (x) => x.t === "text" && (!anyHeading || x.tag !== "p"));
  const holdsCards = (n: LNode) => n.t === "box" && n.children.filter(isCard).length >= 2;
  const out = new Map<LNode, number>();
  let count = 0;
  const walk = (n: LNode, card?: number): void => {
    if (card !== undefined) out.set(n, card);
    if (n.t !== "box") return;
    const cards = card === undefined && holdsCards(n);
    for (const c of n.children) walk(c, card ?? (cards && isCard(c) && !some(c, holdsCards) ? ++count : undefined));
  };
  walk(root);
  return out;
}

/** The block's texts in order, or null when a tag of the source could not be read (isEditable). CSS etc. that is only
 *  not drawn is reported as layout-block-unsupported and stays as written. */
export function layoutTextFields(src: string): LayoutTextField[] | null {
  const { root, issues, texts } = parseLayoutBlock(src);
  if (!isEditable(issues)) return null;
  const cards = cardOf(root);
  return texts.flatMap((source, element) => {
    const { node, at, spots } = source;
    const base = { tag: source.svg ? "text" as const : source.node.tag, element, card: cards.get(node) };
    const fields = spots.flatMap((s, i): LayoutTextField[] => {
      // The outer white space (line breaks, indent) is not text; between two stretches it is.
      const raw = src.slice(s.start, s.end);
      if (!raw.trim() && (i === 0 || i === spots.length - 1)) return [];
      if (source.svg) return [{ ...base, start: s.start + raw.length - raw.trimStart().length, end: s.start + raw.trimEnd().length, text: decodeText(raw).trim(), bold: s.style.bold }];
      const start = i === 0 ? s.start + raw.length - raw.trimStart().length : s.start;
      const end = i === spots.length - 1 ? s.start + raw.trimEnd().length : s.end;
      return [{ ...base, start, end, text: decodeText(src.slice(start, end)), bold: s.style.bold, italic: s.style.italic }];
    });
    return fields.length > 0 ? fields : [{ ...base, start: at, end: at, text: "" }];
  });
}

/** `src` with field `i` rewritten, and the same fields at their new places (so typing goes on in a field that
 *  is empty or ends in a space for a moment). A line break becomes a space: the notation has none inside a
 *  heading/paragraph. null = the text cannot be written there. */
export function setLayoutText(src: string, fields: readonly LayoutTextField[], i: number, value: string): { src: string; fields: LayoutTextField[] } | null {
  const f = fields[i];
  const text = value.replace(/\s*[\r\n]+\s*/g, " ");
  const raw = encodeText(text);
  let start = f.start;
  // A line that starts with ``` would close the Markdown fence: join it to the line above.
  if (raw.trimStart().startsWith("```")) {
    const before = src.slice(0, start);
    if (!before.trim()) return null;
    if (/\n\s*$/.test(before)) start = before.trimEnd().length;
  }
  const shift = raw.length - (f.end - start);
  return {
    src: src.slice(0, start) + raw + src.slice(f.end),
    fields: fields.map((x, k) => (k < i ? x : k === i ? { ...x, start, end: start + raw.length, text } : { ...x, start: x.start + shift, end: x.end + shift })),
  };
}
