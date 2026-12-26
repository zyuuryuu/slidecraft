/**
 * md-form.ts — a form generated from whatever Markdown a slide has (prototype). See md-form-shapes for how the
 * shape is read. The contract:
 *   - detecting changes nothing: the form holds the source string and offsets into it;
 *   - an edit replaces ONE range of the source, so every other character stays as it was;
 *   - an edit that would change what the surrounding lines ARE (typing `---` or ``` into a text field …) is
 *     refused with a reason instead of being written — nothing of the manuscript can disappear through it;
 *   - every non-blank line is either in a field or listed in `kept` (never hidden silently).
 * Pure logic (R2).
 */
import { readLines, type MdLine } from "./md-form-lines";
import type { MdBlock, MdField, MdForm, MdItem, MdKept } from "./md-form-types";
import { absentField, lineField, ownText, textField, wholeLine, word } from "./md-form-fields";
import { bodyBlocks } from "./md-form-shapes";
import { parseMd } from "./md-parser";
import type { LayoutCatalog } from "./template-catalog";
import type { SlideIR } from "./slide-schema";

export type { MdBlock, MdField, MdForm, MdItem, MdKept, MdLabel, MdLabelKey, MdShape } from "./md-form-types";

const BODY = new Set<MdLine["kind"]>(["blank", "h1", "h2", "h3", "quote", "li", "row", "rowsep", "fence", "code", "sep", "text"]);
const KEPT: Partial<Record<MdLine["kind"], MdKept["kind"]>> = { directive: "directive", comment: "comment", image: "image", rule: "other", note: "directive" };

export function detectMdForm(source: string): MdForm {
  const all = readLines(source);
  const noteAt = all.findIndex((l) => l.kind === "note");
  const lines = noteAt < 0 ? all : all.slice(0, noteAt);
  const used = new Set<MdLine>();
  const take = (l: MdLine) => { used.add(l); return l; };

  const titleLine = lines.find((l) => l.kind === "h1");
  if (titleLine) take(titleLine);
  const subLine = titleLine && subtitleAfter(lines, titleLine);
  if (subLine) take(subLine);

  const head: MdField[] = [];
  const tail: MdField[] = [];
  const addable: MdField[] = [];
  const contentStart = lines.find((l) => l.kind !== "blank" && l.kind !== "directive" && l.kind !== "comment")?.start ?? source.length;
  if (titleLine) head.push(lineField(source, "title", word("title"), titleLine, [titleLine.body, titleLine.body + titleLine.text.length]));
  else head.push(absentField("title", word("title"), contentStart, "# ", "\n\n", ["h1"]));
  if (subLine) head.push(lineField(source, "subtitle", word("subtitle"), subLine, ownText(subLine), { drop: wholeLine(source, subLine) }));
  else if (titleLine) addable.push(absentField("subtitle", word("subtitle"), titleLine.end, "\n> ", "", ["quote"]));

  lines.forEach((l, i) => {
    if (l.kind !== "meta" && l.kind !== "field") return;
    take(l);
    const label = l.kind === "meta" ? l.meta! : l.field!;
    const f = lineField(source, `${label}.${i}`, word(label), l, [l.body, l.body + l.text.length], { drop: wholeLine(source, l) });
    (l.field === "callout" || l.field === "source" ? tail : head).push(f);
  });
  if (!unclosedFence(lines)) {
    const lastLine = lines.findLast((l) => l.kind !== "blank");
    const gap = lastLine?.kind === "field" ? "\n" : "\n\n";
    if (lastLine) for (const [kind, name] of [["callout", "Takeaway"], ["source", "Source"]] as const) {
      if (!lines.some((l) => l.field === kind)) addable.push(absentField(kind, word(kind), lastLine.end, `${gap}${name}: `, "", ["field"]));
    }
  }
  if (noteAt >= 0) {
    const notes = all.slice(noteAt + 1);
    const first = notes.findIndex((l) => l.kind !== "blank");
    if (first >= 0) tail.push(textField(source, "notes", word("notes"), notes.slice(first, notes.findLastIndex((l) => l.kind !== "blank") + 1), true, ["quote", "h1", "h2", "h3", "field", "meta"]));
  }

  // Runs of body lines: a directive / field row / image between two lines separates them.
  const runs: MdLine[][] = [[]];
  for (const l of lines) {
    if (BODY.has(l.kind) && !used.has(l)) runs[runs.length - 1].push(l);
    else if (runs[runs.length - 1].length > 0) runs.push([]);
  }
  return {
    source, head, tail, addable,
    body: bodyBlocks(source, runs.filter((r) => r.some((l) => l.kind !== "blank"))),
    kept: lines.flatMap((l) => (KEPT[l.kind] ? [{ kind: KEPT[l.kind]!, text: l.text || source.slice(l.start, l.end).trim() }] : [])),
  };
}

/** The parser's subtitle: `> …` / `## …` right after the title. Several `##` are section headings instead. */
function subtitleAfter(lines: readonly MdLine[], title: MdLine): MdLine | undefined {
  const next = lines.slice(lines.indexOf(title) + 1).find((l) => !["blank", "directive", "comment", "meta", "field"].includes(l.kind));
  if (!next) return undefined;
  if (next.kind === "quote" && next.text !== "") return next;
  return next.kind === "h2" && lines.filter((l) => l.kind === "h2").length === 1 ? next : undefined;
}

const unclosedFence = (lines: readonly MdLine[]) => lines.filter((l) => l.kind === "fence").length % 2 === 1;

// ── Reading ──

export function formFields(form: MdForm): MdField[] {
  const body = form.body.flatMap((b) => (b.type === "table" ? b.rows.flat() : b.type === "items" ? [...b.items.flatMap((i) => i.fields), b.raw] : [b.field]));
  return [...form.head, ...body, ...form.tail, ...form.addable];
}

// ── Writing ──

/** unwritable = the value cannot stand in this field (a line break in a one-line field, an emptied heading …);
 *  breaks-structure = it would turn into notation and change the lines around it. */
export type MdEdit = { ok: true; md: string } | { ok: false; reason: "unwritable" | "breaks-structure" };

export function setMdField(form: MdForm, id: string, value: string): MdEdit {
  const field = formFields(form).find((f) => f.id === id);
  if (!field || field.locked) return { ok: false, reason: "unwritable" };
  if (value === field.value) return { ok: true, md: form.source };
  const s = field.splice(value);
  if (!s) return { ok: false, reason: "unwritable" };
  const md = form.source.slice(0, s.start) + s.text + form.source.slice(s.end);
  return keepsStructure(form.source, md, s.start, s.end, s.start + s.text.length, field.allow)
    ? { ok: true, md }
    : { ok: false, reason: "breaks-structure" };
}

/** The lines outside the edit are still what they were, and the edited lines are of a kind the field allows. */
function keepsStructure(before: string, after: string, start: number, endBefore: number, endAfter: number, allow: readonly string[]): boolean {
  const a = readLines(before);
  const b = readLines(after);
  const headA = a.filter((l) => l.end < start);
  const headB = b.filter((l) => l.end < start);
  const tailA = a.filter((l) => l.start > endBefore);
  const tailB = b.filter((l) => l.start > endAfter);
  const same = (x: MdLine[], y: MdLine[]) => x.length === y.length && x.every((l, i) => l.kind === y[i].kind && l.text === y[i].text);
  if (!same(headA, headB) || !same(tailA, tailB)) return false;
  // Lines the edit only touches at an end (an insertion after a line) keep their own kind.
  const touched = new Set([...allow, ...a.slice(headA.length, a.length - tailA.length).map((l) => l.kind)]);
  return b.slice(headB.length, b.length - tailB.length).every((l) => touched.has(l.kind));
}

type ItemsBlock = Extract<MdBlock, { type: "items" }>;
const itemsBlock = (form: MdForm, id: string) => form.body.find((b): b is ItemsBlock => b.type === "items" && b.id === id);

/** Rebuild one block from item texts, keeping what stood between the items. */
function writeItems(form: MdForm, block: ItemsBlock, texts: string[], gaps: string[]): string {
  const from = block.items[0].start;
  const to = block.items[block.items.length - 1].end;
  let text = texts.map((t, i) => t + (i < texts.length - 1 ? gaps[i] : "")).join("");
  if (block.ordered) text = renumber(text, form.source.slice(from, to));
  return form.source.slice(0, from) + text + form.source.slice(to);
}

const itemText = (form: MdForm, i: MdItem) => form.source.slice(i.start, i.end);
const itemGaps = (form: MdForm, items: readonly MdItem[]) => items.slice(1).map((it, k) => form.source.slice(items[k].end, it.start));

/** Top-level numbers follow the new order when they were in order before. */
function renumber(text: string, before: string): string {
  const indent = before.match(/^[ \t]*/)![0];
  const re = new RegExp(`^${indent}(\\d+)(?=[.)]\\s)`, "gm");
  const nums = [...before.matchAll(re)].map((m) => Number(m[1]));
  if (nums.length === 0 || !nums.every((n, i) => n === nums[0] + i)) return text;
  let n = nums[0];
  return text.replace(re, () => `${indent}${n++}`);
}

/** Swap item `index` with the one `by` places away (+1 = down). Out of range → the source unchanged. */
export function moveMdItem(form: MdForm, blockId: string, index: number, by: 1 | -1): string {
  const block = itemsBlock(form, blockId);
  if (!block?.items[index] || !block.items[index + by]) return form.source;
  const texts = block.items.map((i) => itemText(form, i));
  [texts[index], texts[index + by]] = [texts[index + by], texts[index]];
  return writeItems(form, block, texts, itemGaps(form, block.items));
}

/** Delete an item. The last one stays (clear its fields instead). */
export function deleteMdItem(form: MdForm, blockId: string, index: number): string {
  const block = itemsBlock(form, blockId);
  if (!block?.items[index] || block.items.length < 2) return form.source;
  const gaps = itemGaps(form, block.items);
  gaps.splice(Math.min(index, gaps.length - 1), 1);
  return writeItems(form, block, block.items.filter((_, i) => i !== index).map((i) => itemText(form, i)), gaps);
}

/** Append an item written the way the last one is, with `fill` in place of its texts. */
export function addMdItem(form: MdForm, blockId: string, fill: (field: MdField) => string): string {
  const block = itemsBlock(form, blockId);
  if (!block) return form.source;
  const lastItem = block.items[block.items.length - 1];
  let text = itemText(form, lastItem);
  const splices = lastItem.fields
    .filter((f) => !f.absent)
    .map((f) => f.splice(f.kind === "check" ? "" : fill(f)))
    .filter((s) => s !== null)
    .sort((a, b) => b.start - a.start);
  for (const s of splices) text = text.slice(0, s.start - lastItem.start) + s.text + text.slice(s.end - lastItem.start);
  const gaps = itemGaps(form, block.items);
  return writeItems(form, block, [...block.items.map((i) => itemText(form, i)), text], [...gaps, block.gap]);
}

// ── Back into the slide ──

/** The slide the edited Markdown makes. The Markdown view writes the RESOLVED layout into the text (so the
 *  user sees it); an `auto` slide goes back to `auto`, or one typed letter would pin its layout. null = the
 *  text is no longer exactly one slide. */
export function slideFromForm(old: SlideIR, resolvedLayout: string | undefined, md: string, catalog?: LayoutCatalog): SlideIR | null {
  const { slides } = parseMd(md, catalog);
  if (slides.length !== 1) return null;
  const next = slides[0];
  return {
    ...next,
    layout: old.layout === "auto" && next.layout === resolvedLayout ? "auto" : next.layout,
    ...(old.sourceLineStart !== undefined ? { sourceLineStart: old.sourceLineStart, sourceLineEnd: old.sourceLineEnd } : {}),
  };
}
