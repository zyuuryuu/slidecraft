/**
 * layout-block-look.ts — #1002: change the ICONS and COLOURS of a ```layout block in place. Like the text
 * (layout-block-text), an edit replaces only the characters of that one value, so everything else stays exactly
 * as written. Pure (R2).
 */
import { COLOR_ALIAS, parseColor, type ColorRef } from "./layout-block-color";
import { isEditable, parseLayoutBlock } from "./layout-block-parse";
import { cardOf } from "./layout-block-text";

/** The theme colours a person can pick. */
export const LAYOUT_TOKENS = ["accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "tx1", "tx2", "bg1", "bg2"] as const;
export type LayoutToken = (typeof LAYOUT_TOKENS)[number];

/** One thing whose look can be picked. ground = the fill of a card (or of a box that is in no card);
 *  part = the fill of a box inside a card (a numbered circle, a band). */
export type LayoutLook = {
  /** Its opening tag in the source. */
  start: number;
  end: number;
  /** 1-based card, numbered as the text fields are; undefined = in no card. */
  card?: number;
  /** As written (aliases resolved); undefined = none written, so it is drawn in the colour it inherits. */
  color?: ColorRef;
} & ({ kind: "ground" | "part" } | { kind: "icon"; name: string });

/** The block's icons and filled boxes in order, or null when a tag of the source could not be read
 *  (the same rule as layoutTextFields). */
export function layoutLooks(src: string): LayoutLook[] | null {
  const { root, issues, tags } = parseLayoutBlock(src);
  if (!isEditable(issues)) return null;
  const cards = cardOf(root);
  const opened = new Set<number>(); // cards whose own box has been passed: the boxes that follow are inside it
  return tags.flatMap(({ node, start, end }): LayoutLook[] => {
    const card = cards.get(node);
    const at = { start, end, card };
    const written = node.t === "icon" ? node.style.color : node.style.bg;
    const color = written && { ...written, token: COLOR_ALIAS[written.token] ?? written.token };
    if (node.t === "icon") return [{ ...at, kind: "icon", name: node.name, color }];
    const inside = card !== undefined && opened.has(card);
    if (card !== undefined) opened.add(card);
    return color ? [{ ...at, kind: inside ? "part" : "ground", color }] : [];
  });
}

/** Where the value of attribute `name` is, in source offsets (the last one, which is the one that counts). */
function attrSpan(src: string, look: LayoutLook, name: string): { start: number; end: number } | undefined {
  const tag = src.slice(look.start, look.end);
  let span: { start: number; end: number } | undefined;
  for (const m of tag.matchAll(/([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*("[^"]*"|'[^']*')/g)) {
    if (m[1].toLowerCase() !== name) continue;
    const end = look.start + m.index + m[0].length - 1;
    span = { start: end - (m[2].length - 2), end };
  }
  return span;
}

const splice = (src: string, start: number, end: number, text: string) => src.slice(0, start) + text + src.slice(end);

/** `src` with that icon replaced by `name`. */
export function setLayoutIcon(src: string, look: LayoutLook, name: string): string {
  const at = attrSpan(src, look, "name");
  return at ? splice(src, at.start, at.end, name) : src;
}

/** `src` with that colour's theme token replaced: a tint (`color-mix`) stays as light as it was. An icon with no
 *  colour of its own gets one. */
export function setLayoutColor(src: string, look: LayoutLook, token: LayoutToken): string {
  const style = attrSpan(src, look, "style");
  const prop = look.kind === "icon" ? /^\s*color\s*:/i : /^\s*background(-color)?\s*:/i;
  if (style) {
    let at = style.start;
    let hit: { start: number; end: number } | undefined;
    for (const decl of src.slice(style.start, style.end).split(";")) {
      // Only a value that is drawn: `background: linear-gradient(…)` after it does not count.
      const m = prop.test(decl) && parseColor(decl.slice(decl.indexOf(":") + 1).trim()) && decl.match(/var\(--([a-z0-9]+)\)/i);
      if (m) hit = { start: at + m.index! + "var(--".length, end: at + m.index! + m[0].length - 1 };
      at += decl.length + 1;
    }
    if (hit) return splice(src, hit.start, hit.end, token);
  }
  const decl = `${look.kind === "icon" ? "color" : "background"}:var(--${token})`;
  if (style) return splice(src, style.start, style.start, src.slice(style.start, style.end).trim() ? `${decl}; ` : decl);
  const close = src.slice(look.start, look.end).match(/\s*\/?>$/)!;
  return splice(src, look.start + close.index!, look.start + close.index!, ` style="${decl}"`);
}
