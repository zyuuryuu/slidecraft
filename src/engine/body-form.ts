/**
 * body-form.ts — a body text written freely (no `<!-- kpi -->` …) as separate inputs, when repetition shows what it
 * is: numbered steps, "名前：内容" lines, a schedule, repeated headings … The declared kinds are group-form's; an
 * item here is the same piece of text (heading + body paragraphs) and is read and written by the same functions, so
 * there is one set of rules for both (R8).
 *
 * The body becomes BLOCKS of items plus the blank lines between them; bodyParagraphs() puts them back unchanged. An
 * edit replaces the paragraphs of one item. A list is split only when EVERY item fits; otherwise it stays one text
 * with nothing hidden. Items left empty are kept while editing and are not written. Pure logic (R2).
 */
import type { Paragraph } from "./slide-schema";
import { parseInline, serializeInline } from "./md-inline";
import { MAX_NEST_LEVEL } from "./paragraph-nesting";
import { isBlankParagraphs } from "./placeholder-binding";
import { paragraphsToText } from "./field-text";
import { itemBody } from "./group-form";
import { commonRows, type ItemRows } from "./item-rows";
import { emptyParts, isEmptyParts, isNumberish, joinParts, readLineShape, type LineParts, type LineShape } from "./line-parts";

/** The kinds an item with a heading can be (the words of `groupKind`). */
export type HeadedShape = "step" | "kpi" | "compare" | "card";

export interface BodyItem {
  /** As they stand in the body. */
  paragraphs: Paragraph[];
  /** "lines" only: the inputs of the line. */
  parts?: LineParts;
}

interface Pieces { items: BodyItem[]; /** The blank lines after item i. */ gaps: Paragraph[][]; /** … and after the last. */ tail: Paragraph[] }
export type LinesBlock = Pieces & { type: "lines"; shape: LineShape };
/** nested = the heading is a list item and the body its sub-items. */
export type HeadedBlock = Pieces & { type: "headed"; shape: HeadedShape; nested?: "ordered" | "bullets"; rows?: ItemRows };
/** text = as written; heading = the heading of a section whose content is the next blocks. One item each. */
export type BodyBlock = LinesBlock | HeadedBlock | (Pieces & { type: "text" | "heading" });
export interface BodyForm { lead: Paragraph[]; blocks: BodyBlock[] }

const BLANK: Paragraph = { segments: [{ text: "" }] };
const isBlank = (p: Paragraph) => isBlankParagraphs([p]);
const inline = (p: Paragraph) => serializeInline(p.segments);

/** Cut `ps` at `starts`: each piece with its trailing blank lines apart. */
function cut(ps: readonly Paragraph[], starts: readonly number[]): Pieces {
  const split = starts.map((s, k) => {
    const piece = ps.slice(s, starts[k + 1]);
    const end = piece.findLastIndex((p) => !isBlank(p)) + 1;
    return { paragraphs: piece.slice(0, end), gap: piece.slice(end) };
  });
  return { items: split.map(({ paragraphs }) => ({ paragraphs })), gaps: split.slice(0, -1).map((s) => s.gap), tail: split.at(-1)?.gap ?? [] };
}

// ── Reading ──

export function readBody(paragraphs: readonly Paragraph[]): BodyForm {
  const first = paragraphs.findIndex((p) => !isBlank(p));
  if (first < 0) return { lead: [...paragraphs], blocks: [] };
  const ps = paragraphs.slice(first);
  const heads = indexes(ps, (p) => !!p.heading);
  const blocks = plainBlocks(ps.slice(0, heads[0]));
  if (heads.length > 0) {
    const pieces = cut(ps, heads);
    const shape = headedShape(pieces.items.map((i) => i.paragraphs));
    if (shape) blocks.push(headed(pieces, shape));
    else heads.forEach((h, k) => {
      const section = ps.slice(h, heads[k + 1]);
      const body = section.findIndex((p, i) => i > 0 && !isBlank(p));
      const end = body < 0 ? section.length : body;
      blocks.push({ type: "heading", ...cut(section.slice(0, end), [0]) }, ...plainBlocks(section.slice(end)));
    });
  }
  return { lead: paragraphs.slice(0, first), blocks };
}

const indexes = (ps: readonly Paragraph[], is: (p: Paragraph) => boolean) => ps.flatMap((p, i) => (is(p) ? [i] : []));

function headed(pieces: Pieces, shape: HeadedShape, nested?: HeadedBlock["nested"]): HeadedBlock {
  const block: HeadedBlock = { type: "headed", shape, ...(nested ? { nested } : {}), ...pieces };
  const rows = shape === "kpi" ? null : commonRows(pieces.items.map((i) => itemBody(shape, groupParagraphs(block, i))!));
  return rows ? { ...block, rows } : block;
}

const STEP_HEAD = /^(?:手順|ステップ|step|phase|フェーズ|第)\s*[\d０-９一二三四五]+|^(?:\d+|[①-⑨])\s*[.)．、\s]/i;
const TWO_SIDES = [/案|プラン|plan|option/i, /メリット|デメリット|利点|欠点|長所|短所|pros|cons/i, /before|after|現状|課題|今後|目標|あるべき|導入[前後]|以前|以後/i];

/** Repeated headings are items only when each carries one plain piece of the same sort; else sections of their own. */
function headedShape(items: readonly Paragraph[][]): HeadedShape | null {
  const bodies = items.map((ps) => ps.slice(1).filter((p) => !isBlank(p)));
  if (items.length < 2 || bodies.some((b) => b.length === 0)) return null;
  const names = items.map((ps) => inline(ps[0]));
  const byName = names.every((n) => STEP_HEAD.test(n)) ? "step" : names.length === 2 && TWO_SIDES.some((re) => names.every((n) => re.test(n))) ? "compare" : "card";
  if (commonRows(bodies)) return byName;
  if (items.every((ps) => isNumberish(inline(ps[1]))) && bodies.every((b) => b.length <= 3)) return "kpi";
  if (!bodies.every((b) => b.every((p) => p.bullet)) && !bodies.every((b) => b.every((p) => !p.bullet))) return null;
  return bodies.some((b) => linesOf(b) !== null) ? null : byName; // a list inside has inputs of its own
}

function linesOf(ps: readonly Paragraph[]) {
  const flat = ps.every((p) => !p.level && !!p.bullet === !!ps[0].bullet);
  const read = flat ? readLineShape(ps.map(inline), ps.every((p) => p.ordered)) : null;
  return read?.shape === "change" && !ps[0].bullet ? null : read; // "A → B" outside a list is a sentence
}

/** Text without headings: each run of list items / of lines by its own shape; what has none stays one text. */
function plainBlocks(ps: readonly Paragraph[]): BodyBlock[] {
  const out: BodyBlock[] = [];
  let text: Paragraph[] = [];
  const flush = () => {
    if (text.length > 0) out.push({ type: "text", ...cut(text, [0]) });
    text = [];
  };
  for (let i = 0; i < ps.length; ) {
    let j = i + 1;
    while (j < ps.length && (isBlank(ps[j]) || !!ps[j].bullet === !!ps[i].bullet)) j++;
    const run = ps.slice(i, j);
    const block = linesBlock(run) ?? nestedBlock(run);
    if (block) { flush(); out.push(block); } else text.push(...run);
    i = j;
  }
  flush();
  return out;
}

function linesBlock(run: readonly Paragraph[]): LinesBlock | null {
  const read = linesOf(run.filter((p) => !isBlank(p)));
  if (!read) return null;
  const pieces = cut(run, indexes(run, (p) => !isBlank(p)));
  return { type: "lines", shape: read.shape, ...pieces, items: pieces.items.map((item, k) => ({ ...item, parts: read.parts[k] })) };
}

function nestedBlock(run: readonly Paragraph[]): HeadedBlock | null {
  if (!run[0].bullet || run[0].level) return null;
  const tops = indexes(run, (p) => !!p.bullet && !p.level);
  const pieces = cut(run, tops);
  const parents = pieces.items.filter((i) => i.paragraphs.length > 1).length;
  if (tops.length < 2 || parents * 2 < tops.length) return null;
  const ordered = tops.every((t) => run[t].ordered);
  return headed(pieces, ordered ? "step" : "card", ordered ? "ordered" : "bullets");
}

/** Is there anything to show as separate inputs? */
export const hasShape = (form: BodyForm): boolean => form.blocks.some((b) => b.type !== "text");

// ── An item as group-form reads it: a heading paragraph, then the body ──

export function groupParagraphs(block: HeadedBlock, item: BodyItem): Paragraph[] {
  if (!block.nested) return item.paragraphs;
  return item.paragraphs.map((p, i) => {
    if (i === 0 && !p.level) return { segments: p.segments, heading: true };
    const { level = 0, ...rest } = p;
    return level > 1 ? { ...rest, level: level - 1 } : rest;
  });
}

function fromGroupParagraphs(block: HeadedBlock, ps: readonly Paragraph[]): Paragraph[] {
  if (!block.nested || isBlankParagraphs([...ps])) return [...ps];
  return ps.map((p) => {
    if (p.heading) return { segments: p.segments, bullet: true, ...(block.nested === "ordered" ? { ordered: true } : {}) };
    return isBlank(p) ? p : { ...p, bullet: true, level: Math.min((p.level ?? 0) + 1, MAX_NEST_LEVEL) };
  });
}

// ── Writing ──

const isEmpty = (item: BodyItem) => (item.parts ? isEmptyParts(item.parts) : isBlankParagraphs(item.paragraphs));

export function bodyParagraphs(form: BodyForm): Paragraph[] {
  return [...form.lead, ...form.blocks.flatMap((b) => {
    const kept = b.items.flatMap((item, i) => (isEmpty(item) ? [] : [i]));
    return kept.flatMap((i, k) => [...b.items[i].paragraphs, ...(k === kept.length - 1 ? b.tail : b.gaps[i])]);
  })];
}

/** Does `form` say what the slide says? (A cleared body is absent from the slide.) */
export function isBodyOf(form: BodyForm, paragraphs: readonly Paragraph[]): boolean {
  const mine = bodyParagraphs(form);
  return paragraphsToText(mine) === paragraphsToText([...paragraphs]) || (isBlankParagraphs(mine) && isBlankParagraphs(paragraphs));
}

const withBlock = (form: BodyForm, b: number, change: (block: BodyBlock) => BodyBlock): BodyForm =>
  ({ ...form, blocks: form.blocks.map((block, i) => (i === b ? change(block) : block)) });
const withItem = (form: BodyForm, b: number, k: number, change: (item: BodyItem, block: BodyBlock) => BodyItem): BodyForm =>
  withBlock(form, b, (block) => ({ ...block, items: block.items.map((item, i) => (i === k ? change(item, block) : item)) }));

const lineOf = (like: Paragraph, parts: LineParts): BodyItem => ({ paragraphs: [{ ...like, segments: parseInline(joinParts(parts)) }], parts });

export const setLine = (form: BodyForm, b: number, k: number, parts: LineParts): BodyForm =>
  withItem(form, b, k, (item) => lineOf(item.paragraphs[0], parts));

/** `paragraphs` as group-form wrote them (or a text block's own). */
export const setBodyItem = (form: BodyForm, b: number, k: number, paragraphs: readonly Paragraph[]): BodyForm =>
  withItem(form, b, k, (_, block) => ({ paragraphs: block.type === "headed" ? fromGroupParagraphs(block, paragraphs) : [...paragraphs] }));

/** Swap item `k` with the one `by` places away; the blank lines between stay where they are. */
export const moveBodyItem = (form: BodyForm, b: number, k: number, by: 1 | -1): BodyForm => withBlock(form, b, (block) => {
  const items = [...block.items];
  if (!items[k] || !items[k + by]) return block;
  [items[k], items[k + by]] = [items[k + by], items[k]];
  return { ...block, items };
});

export const deleteBodyItem = (form: BodyForm, b: number, k: number): BodyForm => withBlock(form, b, (block) => ({
  ...block, items: block.items.filter((_, i) => i !== k), gaps: block.gaps.filter((_, i) => i !== Math.min(k, block.gaps.length - 1)),
}));

/** One more item at the end, written like the last one. */
export const addBodyItem = (form: BodyForm, b: number): BodyForm => withBlock(form, b, (block) => {
  const last = block.items[block.items.length - 1];
  const item: BodyItem = last.parts ? lineOf(last.paragraphs[0], emptyParts(last.parts)) : { paragraphs: [] };
  return { ...block, items: [...block.items, item], gaps: [...block.gaps, block.gaps.at(-1) ?? (block.type === "headed" && !block.nested ? [{ ...BLANK }] : [])] };
});
