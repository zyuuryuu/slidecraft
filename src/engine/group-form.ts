/**
 * group-form.ts — #990: one item of a KPI / step / card / comparison slide as separate inputs
 * (KPI: name / value / note; the others: heading / body), instead of its "### 見出し\n本文" Markdown.
 *
 * Reads and writes the item's PARAGRAPHS, so an edit replaces only the paragraphs of the edited field and
 * the serializer writes every other line as before. Which paragraph is the KPI value follows what is drawn
 * (kpi-value-line, which group-binding reads too). An item that does not have this shape (two
 * headings, a heading below text) reads as null and keeps its single Markdown input — never reshaped.
 * Also the item list itself: add / delete / reorder, carrying figures and `step *` along. Pure (R2).
 */
import type { Paragraph, PlaceholderContent, SlideIR } from "./slide-schema";
import { paragraphsToText, textToParagraphs } from "./field-text";
import { keepTextAbove } from "./text-above";
import { indentForLevel, listLevels } from "./paragraph-nesting";
import { columnWidthsField, takesMark } from "./md-separators";
import { matchListItem } from "./list-markers";
import { parseInline, serializeInline } from "./md-inline";
import { isBlankParagraphs } from "./placeholder-binding";
import { kpiValueIndex } from "./kpi-value-line";
import { slideFigures } from "./slide-figures";
import { withFigures } from "./slide-figure-edit";

export type GroupField = "heading" | "value" | "body";
/** bullets = every line is a `- ` item (the text is the bare lines); plain = none is; mixed = both, or
 *  numbered (the text keeps its marks). */
export type BodyMode = "bullets" | "plain" | "mixed";

export interface GroupItem {
  heading: string;
  /** KPI only. */
  value?: string;
  body: string;
  /** undefined = no body yet. */
  mode?: BodyMode;
}

/** More than this many items cannot be told from other content idxs (1-9 are the body regions). */
export const MAX_GROUP_ITEMS = 9;
const isItemIdx = (idx: string) => /^[1-9]$/.test(idx);
const BLANK: Paragraph = { segments: [{ text: "" }] };
const isBlank = (p: Paragraph) => isBlankParagraphs([p]);

/** `gap` = the blank line between a KPI's name and its number (#1184). */
interface Parts { heading?: Paragraph; gap?: Paragraph[]; value?: Paragraph; lead: Paragraph[]; body: Paragraph[]; trail: Paragraph[] }

function split(isKpi: boolean, paragraphs: readonly Paragraph[]): Parts | null {
  const hasHeading = !!paragraphs[0]?.heading;
  const rest = hasHeading ? paragraphs.slice(1) : [...paragraphs];
  if (rest.some((p) => p.heading)) return null;
  const gap = isKpi ? rest.splice(0, kpiValueIndex(rest)) : [];
  const value = isKpi ? rest.shift() : undefined;
  const first = rest.findIndex((p) => !isBlank(p));
  const last = rest.findLastIndex((p) => !isBlank(p));
  return {
    ...(hasHeading ? { heading: paragraphs[0] } : {}),
    ...(gap.length ? { gap } : {}),
    ...(value ? { value } : {}),
    lead: first < 0 ? rest : rest.slice(0, first),
    body: first < 0 ? [] : rest.slice(first, last + 1),
    trail: first < 0 ? [] : rest.slice(last + 1),
  };
}

function bodyMode(body: readonly Paragraph[]): BodyMode | undefined {
  if (body.length === 0) return undefined;
  if (body.every((p) => p.bullet && !p.ordered)) return "bullets";
  return body.some((p) => p.bullet) ? "mixed" : "plain";
}

export function readGroupItem(kind: SlideIR["groupKind"], paragraphs: readonly Paragraph[]): GroupItem | null {
  const isKpi = kind === "kpi";
  const s = split(isKpi, paragraphs);
  if (!s) return null;
  const mode = bodyMode(s.body);
  return {
    heading: s.heading ? serializeInline(s.heading.segments) : "",
    ...(isKpi ? { value: s.value ? serializeInline(s.value.segments) : "" } : {}),
    body: mode === "bullets" ? s.body.map((p) => indentForLevel(p.level ?? 0) + serializeInline(p.segments)).join("\n") : paragraphsToText(s.body),
    ...(mode ? { mode } : {}),
  };
}

/** The body text a field shows → its paragraphs. A heading cannot stand in a body (it would split the item). */
function bodyParagraphs(text: string, mode: BodyMode): Paragraph[] {
  if (text.trim() === "") return [];
  if (mode !== "bullets") return textToParagraphs(text).map((p) => (p.heading ? { segments: p.segments } : p));
  const levels = listLevels();
  return text.split("\n").filter((l) => l.trim() !== "").map((line) => {
    const level = levels.item(line);
    const bare = line.trimStart();
    const pasted = matchListItem(bare); // a pasted "- 項目" is an item, not an item that starts with "-"
    return { segments: parseInline(pasted && !pasted.ordered ? pasted.content : bare), bullet: true, ...(level > 0 ? { level } : {}) };
  });
}

/** `paragraphs` with one field set. `mode` = how the body text is written (used for "body" only). */
export function writeGroupItem(kind: SlideIR["groupKind"], paragraphs: readonly Paragraph[], field: GroupField, text: string, mode: BodyMode = "bullets"): Paragraph[] {
  const s = split(kind === "kpi", isBlankParagraphs([...paragraphs]) ? [] : paragraphs); // a new item starts from nothing
  if (!s) return [...paragraphs];
  if (field === "heading") {
    if (text) s.heading = { ...s.heading, segments: parseInline(text), heading: true };
    else delete s.heading;
  } else if (field === "value") {
    s.value = text ? { ...s.value, segments: parseInline(text) } : { ...BLANK };
  } else {
    return setItemBody(kind, paragraphs, bodyParagraphs(text, mode));
  }
  return joinItem(kind, s);
}

/** An item's paragraphs below its heading (and KPI value), without the blank lines around them. */
export const itemBody = (kind: SlideIR["groupKind"], paragraphs: readonly Paragraph[]): Paragraph[] | null => split(kind === "kpi", paragraphs)?.body ?? null;

/** `paragraphs` with its body replaced. */
export function setItemBody(kind: SlideIR["groupKind"], paragraphs: readonly Paragraph[], body: Paragraph[]): Paragraph[] {
  const s = split(kind === "kpi", isBlankParagraphs([...paragraphs]) ? [] : paragraphs);
  if (!s) return [...paragraphs];
  return joinItem(kind, { ...s, body, ...(body.length === 0 ? { trail: [] } : {}) });
}

function joinItem(kind: SlideIR["groupKind"], s: Parts): Paragraph[] {
  const tail = [...s.lead, ...s.body, ...s.trail];
  // The KPI value line stays (blank) while there is a note, or the note's first line would become the value.
  const value = kind === "kpi" && (s.value || s.body.length > 0) ? [s.value ?? { ...BLANK }] : [];
  let item = [...(s.gap ?? []), ...value, ...tail];
  if (value.length > 0) {
    // #1184: what is written must be read back as the same number (or as none).
    const read = item[kpiValueIndex(item)];
    if (read !== value[0]) item = isBlank(value[0]) ? [{ ...BLANK }, ...item] : [...value, ...tail];
  }
  const out = [...(s.heading ? [s.heading] : []), ...item];
  return isBlankParagraphs(out) ? [{ ...BLANK }] : out;
}

// ── The item list ──

/** How many items the slide has: the last one with text, a figure or a `step *`. */
export function groupItemCount(slide: SlideIR): number {
  const ns = [
    ...slide.placeholders.filter((p) => isItemIdx(p.idx)).map((p) => Number(p.idx)),
    ...slideFigures(slide).filter((f) => isItemIdx(f.placeholderIdx)).map((f) => Number(f.placeholderIdx)),
    ...(takesMark(slide.groupKind) ? slide.currentSteps ?? [] : []),
  ];
  return Math.min(MAX_GROUP_ITEMS, Math.max(0, ...ns));
}

/** Does item `n` hold a figure / table? (Deleting the item would delete it too.) */
export function groupItemHasFigure(slide: SlideIR, n: number): boolean {
  return slideFigures(slide).some((f) => f.placeholderIdx === String(n));
}

/** Set item `n`'s paragraphs (an emptied item stays in the list, unlike a cleared field). */
export function setGroupItem(slide: SlideIR, n: number, paragraphs: Paragraph[]): SlideIR {
  const idx = String(n);
  const placeholders = slide.placeholders.some((p) => p.idx === idx)
    ? slide.placeholders.map((p) => (p.idx === idx ? { ...p, paragraphs } : p))
    : [...slide.placeholders, { idx, paragraphs }];
  return keepTextAbove(slide, { ...slide, placeholders });
}

/** Renumber the items: `order[i]` = the old number of the new item i+1. Items left out are deleted. */
function reorder(slide: SlideIR, order: readonly number[]): SlideIR {
  const to = (idx: string) => { const i = order.indexOf(Number(idx)); return i < 0 ? undefined : String(i + 1); };
  const placeholders: PlaceholderContent[] = slide.placeholders.flatMap((p) => {
    if (!isItemIdx(p.idx)) return [p];
    const idx = to(p.idx);
    return idx ? [{ ...p, idx }] : [];
  });
  let next: SlideIR = { ...slide, placeholders };
  const figures = slideFigures(slide);
  if (figures.some((f) => isItemIdx(f.placeholderIdx))) {
    next = withFigures(next, figures.flatMap((f) => {
      if (!isItemIdx(f.placeholderIdx)) return [f];
      const placeholderIdx = to(f.placeholderIdx);
      return placeholderIdx ? [{ ...f, placeholderIdx }] : [];
    }));
  }
  if (slide.columnWidths) {
    delete next.columnWidths;
    next = { ...next, ...columnWidthsField(order.map((n) => slide.columnWidths![n - 1] ?? null)) };
  }
  return slide.currentSteps ? withCurrentSteps(next, slide.currentSteps.flatMap((n) => to(String(n)) ?? []).map(Number)) : next;
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Swap item `n` with the one `by` places away. Out of range → the same slide. */
export function moveGroupItem(slide: SlideIR, n: number, by: 1 | -1): SlideIR {
  const count = groupItemCount(slide);
  if (n < 1 || n > count || n + by < 1 || n + by > count) return slide;
  const order = range(count);
  [order[n - 1], order[n - 1 + by]] = [order[n - 1 + by], order[n - 1]];
  return reorder(slide, order);
}

export function deleteGroupItem(slide: SlideIR, n: number): SlideIR {
  return reorder(slide, range(groupItemCount(slide)).filter((k) => k !== n));
}

export function addGroupItem(slide: SlideIR): SlideIR {
  const n = groupItemCount(slide) + 1;
  return n > MAX_GROUP_ITEMS ? slide : setGroupItem(slide, n, [{ ...BLANK }]);
}

function withCurrentSteps(slide: SlideIR, steps: readonly number[]): SlideIR {
  const next: SlideIR = { ...slide };
  if (steps.length > 0) next.currentSteps = [...steps].sort((a, b) => a - b);
  else delete next.currentSteps;
  return next;
}

/** The `*` of `<!-- step * -->` / `card *` / `compare *` on / off for item `n`. */
export function setCurrentStep(slide: SlideIR, n: number, on: boolean): SlideIR {
  return withCurrentSteps(slide, [...(slide.currentSteps ?? []).filter((k) => k !== n), ...(on ? [n] : [])]);
}
