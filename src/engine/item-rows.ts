/**
 * item-rows.ts — items that all carry the same named lines ("担当：田中" / "期限：7月末" in every one): the names
 * become the names of the inputs. Works on an item's BODY paragraphs, whatever made it an item — a `<!-- card -->`
 * or a repeated heading (group-form, body-form). Pure logic (R2).
 */
import type { Paragraph } from "./slide-schema";
import { parseInline, serializeInline } from "./md-inline";
import { isBlankParagraphs } from "./placeholder-binding";
import { isArrow, joinParts, pairParts, setPart, type LineParts } from "./line-parts";

export interface ItemRows {
  names: readonly string[];
  /** A row as it is written here: a row an item does not have yet is written the same way. */
  like: Paragraph;
}
type Body = readonly Paragraph[];

const isBlank = (p: Paragraph) => isBlankParagraphs([p]);
const partsOf = (p: Paragraph): LineParts | null => {
  const parts = p.heading || p.level ? null : pairParts(serializeInline(p.segments));
  return parts && !isArrow(parts) ? parts : null;
};
const nameOf = (p: Paragraph): string | undefined => partsOf(p)?.[1].trim();

/** Each body's row names; null when a line is no row, or a name stands twice in one body. */
function namesOf(body: Body): string[] | null {
  const names = body.filter((p) => !isBlank(p)).map(nameOf);
  return names.every((n) => n !== undefined) && new Set(names).size === names.length ? names : null;
}

/** The rows these bodies share. Every name has to stand in at least half of them, and in two or more. */
export function commonRows(bodies: readonly Body[]): ItemRows | null {
  if (bodies.length < 2) return null;
  const count = new Map<string, number>();
  for (const body of bodies) {
    const names = namesOf(body);
    if (!names) return null;
    for (const n of names) count.set(n, (count.get(n) ?? 0) + 1);
  }
  const like = bodies.flat().find((p) => !isBlank(p));
  if (!like || count.size > 8 || [...count.values()].some((n) => n < 2 || n * 2 < bodies.length)) return null;
  return { names: [...count.keys()], like };
}

/** Can `rows` still show everything in these bodies? */
export const rowsFit = (rows: ItemRows, bodies: readonly Body[]): boolean =>
  bodies.every((b) => namesOf(b)?.every((n) => rows.names.includes(n)) ?? false);

export function readRow(body: Body, name: string): string {
  const row = body.find((p) => nameOf(p) === name);
  return row ? partsOf(row)![3] : "";
}

/** `body` with one row set. Emptying it removes the line; filling a missing one puts it in the rows' order. */
export function writeRow(body: Body, rows: ItemRows, name: string, value: string): Paragraph[] {
  const at = body.findIndex((p) => nameOf(p) === name);
  if (value === "") return body.filter((_, i) => i !== at);
  const write = (p: Paragraph, parts: LineParts): Paragraph => ({ ...p, segments: parseInline(joinParts(setPart(parts, 1, value))) });
  if (at >= 0) return body.map((p, i) => (i === at ? write(p, partsOf(p)!) : p));
  const near = body.find((p) => !isBlank(p)) ?? rows.like;
  const before = new Set(rows.names.slice(0, rows.names.indexOf(name)));
  const after = body.findLastIndex((p) => before.has(nameOf(p) ?? ""));
  return [...body.slice(0, after + 1), write(near, setPart(partsOf(near)!, 0, name)), ...body.slice(after + 1)];
}
