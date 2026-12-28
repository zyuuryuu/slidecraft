/**
 * layout-block-svg-edit.ts — change one attribute of one element of a ```layout drawing in place (the slide form).
 * Like the block's text and colours, an edit replaces only the characters of that value. Pure (R2).
 */
import { COLOR_ALIAS, parseColor, type ColorRef } from "./layout-block-color";
import { isSvgText } from "./layout-block-media";
import { parseLayoutBlock } from "./layout-block-parse";

export interface SvgPart {
  /** Its opening tag in the source. */
  start: number;
  end: number;
  /** 1-based drawing it is in, and its number among the drawing's elements of the same tag. */
  drawing: number;
  n: number;
  tag: string;
  attrs: Record<string, string>;
  /** The characters of a `<text>`. */
  text?: string;
}

/** What can be set on each tag, in the order the form shows it. */
const PLACE: Record<string, readonly string[]> = {
  rect: ["x", "y", "width", "height", "rx"], circle: ["cx", "cy", "r"], ellipse: ["cx", "cy", "rx", "ry"], line: ["x1", "y1", "x2", "y2"],
  polyline: ["points"], polygon: ["points"], path: ["d"], text: ["x", "y"], tspan: ["x", "y", "dy"],
};
const isLine = (tag: string) => tag === "line" || tag === "polyline" || tag === "path";
export const isWriting = (tag: string) => tag === "text" || tag === "tspan";
/** Rarely needed: shown where they are written. */
const RARE = ["opacity", "stroke-opacity", "dominant-baseline"];
export function partControls({ tag, attrs }: Pick<SvgPart, "tag" | "attrs">): { color: string[]; style: string[]; place: readonly string[] } {
  const rare = RARE.filter((a) => a in attrs);
  if (isWriting(tag)) return { color: ["fill"], style: ["font-size", "font-weight", ...(tag === "text" ? ["text-anchor"] : []), ...rare], place: PLACE[tag] };
  return {
    color: tag === "line" ? ["stroke"] : ["fill", "stroke"],
    style: [...(tag === "line" ? [] : ["fill-opacity"]), "stroke-width", "stroke-dasharray", ...(isLine(tag) ? ["marker-start", "marker-end"] : []), ...rare],
    place: PLACE[tag],
  };
}

export function svgParts(src: string): SvgPart[] {
  const { drawn } = parseLayoutBlock(src);
  const drawings = [...new Set(drawn.map((d) => d.svg))];
  const count = new Map<string, number>();
  return drawn.map(({ svg, item, tag, attrs, start, end }) => {
    const drawing = drawings.indexOf(svg) + 1;
    const key = `${drawing} ${tag}`, n = (count.get(key) ?? 0) + 1;
    count.set(key, n);
    return { start, end, drawing, n, tag, attrs, ...(tag === "text" && isSvgText(item) ? { text: item.lines.map((l) => l.parts.map((p) => p.text).join("")).filter(Boolean).join(" ") } : {}) };
  });
}

/** An attribute's colour: a theme colour, `none`, or undefined (not written, or not readable). */
export function partColor(part: SvgPart, name: string): ColorRef | "none" | undefined {
  const v = part.attrs[name];
  if (v?.trim().toLowerCase() === "none") return "none";
  const c = v === undefined ? undefined : parseColor(v);
  return c && { ...c, token: COLOR_ALIAS[c.token] ?? c.token };
}

const escapeAttr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** `src` with attribute `name` of `part` set to `value` (null = removed), or null when the block would not take it. */
export function setPartAttr(src: string, part: SvgPart, name: string, value: string | null): string | null {
  const tag = src.slice(part.start, part.end);
  let at: { start: number; end: number } | undefined;
  for (const m of tag.matchAll(/\s+([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*(?:"[^"]*"|'[^']*')/g)) {
    if (m[1].toLowerCase() === name) at = { start: part.start + m.index, end: part.start + m.index + m[0].length }; // the last one counts
  }
  const close = part.start + tag.match(/\s*\/?>$/)!.index!;
  const text = value === null ? "" : ` ${name}="${escapeAttr(value)}"`;
  const next = src.slice(0, at?.start ?? close) + text + src.slice(at?.end ?? close);
  if (next === src) return src;
  return parseLayoutBlock(next).issues.length > parseLayoutBlock(src).issues.length ? null : next;
}

/** The colour of attribute `name` replaced by a theme colour; a tint stays as light as it was. */
export function setPartColor(src: string, part: SvgPart, name: string, token: string): string | null {
  const was = part.attrs[name];
  const next = token === "none" ? "none" : was && parseColor(was) ? was.replace(/var\(--[a-z0-9]+\)/i, `var(--${token})`) : `var(--${token})`;
  return setPartAttr(src, part, name, next);
}
