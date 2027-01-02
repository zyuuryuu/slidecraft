/**
 * slide-notations.ts — #989 / #991: the ONE table of "which Markdown notations a slide can carry", so the
 * slide form can show every one of them (an input, or a line saying it is there with a way to its Markdown).
 *
 * Adding a notation means adding a SlideIR field, a figure-block field, a group kind, a figure kind or a
 * directive comment. The `Record`s below are keyed by those types, so a new one does not COMPILE until it
 * is mapped here; tests/form-notation-coverage-989.test.tsx then fails until it has a sample AND the form
 * renders something for it (`data-notation="<id>"`). `null` = internal bookkeeping, not a notation.
 *
 * Also where each use sits in the slide's Markdown (notationOffset): found by searching for exactly what
 * the serializer writes (figureMd / arrangeLine / …), never by a second reading of the grammar (R8).
 * Pure (R2).
 */
import type { FigureBlock, FigureKind, SlideIR } from "./slide-schema";
import { hasText } from "./slide-roles";
import { isFieldIdx } from "./field-rows";
import { isLayoutBlock } from "./layout-block-parse";
import { slideFigures } from "./slide-figures";
import { arrangeLine, isGroupedSlide, markerLine, slideMarker } from "./slide-markers";
import { figureMd, getPlaceholderText, notesLines, fieldRowLines } from "./md-serializer-shared";
import { columnLine } from "./md-separators";
import { markLine } from "./figure-marks";
import { highlightLine } from "./table-highlight";

export type NotationId =
  | "layoutPin" | "text" | "fieldRow" | "group"
  | "diagram" | "mermaid" | "table" | "highlight" | "code" | "layoutBlock" | "image" | "marks"
  | "arrange" | "columnWidths" | "section" | "statement" | "quote" | "currentSteps" | "notes" | "toc";

/** Every SlideIR field → the notations it stores. */
export const SLIDE_FIELD_NOTATIONS = {
  layout: ["layoutPin"],
  placeholders: ["text", "fieldRow"],
  diagram: ["diagram"],
  mermaidBlock: ["mermaid"],
  table: ["table", "highlight"],
  code: ["code", "layoutBlock"],
  image: ["image"],
  figures: ["diagram", "mermaid", "table", "code", "layoutBlock", "image"],
  groupKind: ["group", "statement", "quote"],
  currentSteps: ["currentSteps"],
  notes: ["notes"],
  sectionBreak: ["section"],
  arrange: ["arrange"],
  columnWidths: ["columnWidths"],
  derived: ["toc"],
  sourceLineStart: null,
  sourceLineEnd: null,
} as const satisfies Record<keyof SlideIR, readonly NotationId[] | null>;

/** Every `groupKind` value → its notation (statement / quote ride the field but are not groups). */
export const GROUP_KIND_NOTATION = {
  card: "group", step: "group", kpi: "group", compare: "group", beforeAfter: "group",
  statement: "statement", quote: "quote",
} as const satisfies Record<NonNullable<SlideIR["groupKind"]>, NotationId>;

type BlockFields<K extends FigureKind> = Record<Exclude<keyof Extract<FigureBlock, { kind: K }>, "kind">, NotationId | null>;

/** Every field of every figure block → the notation whose form shows it. */
export const FIGURE_FIELD_NOTATION = {
  diagram: { yaml: "diagram", placeholderIdx: null, marks: "marks", textAbove: null },
  mermaid: { mermaid: "mermaid", placeholderIdx: null, svgCache: null, marks: "marks", textAbove: null },
  table: { rows: "table", header: null, align: "table", highlights: "highlight", placeholderIdx: null, marks: "marks", textAbove: null },
  code: { content: "code", lang: "code", placeholderIdx: null, textAbove: null },
  image: { src: "image", alt: "image", placeholderIdx: null, rect: "image", fit: "image", aspect: null, behind: "image", marks: "marks", textAbove: null },
} as const satisfies { [K in FigureKind]: BlockFields<K> };

/** Every word of md-comments' DIRECTIVE_COMMENT_RE → its notation (null = plain columns: the split itself
 *  shows as one text field per column). */
export const DIRECTIVE_NOTATION: Readonly<Record<string, NotationId | null>> = {
  slide: "layoutPin", mark: "marks", highlight: "highlight",
  col: null, kpi: "group", step: "group", card: "group", compare: "group", before: "group", after: "group",
  note: "notes", section: "section", toc: "toc", statement: "statement", quote: "quote",
  arrange: "arrange", stack: "arrange", fill: "arrange", width: "columnWidths",
};

/** One notation a slide uses. `figure` = its 0-based place in slideFigures (absent for a behind image and
 *  for slide-level notations); `idx` = the placeholder content it is about. */
export interface NotationUse {
  id: NotationId;
  figure?: number;
  idx?: string;
}

/** The notation of a body visual (a ```layout fence is stored as code). */
export function figureNotation(f: FigureBlock): NotationId {
  return f.kind === "code" && isLayoutBlock(f) ? "layoutBlock" : f.kind;
}

/** The notation of the text at placeholder content `idx`. */
export function textNotation(slide: SlideIR, idx: string): NotationId {
  if (isFieldIdx(idx)) return "fieldRow";
  return isGroupedSlide(slide) && /^[1-9]$/.test(idx) ? "group" : "text";
}

/** Every notation `slide` uses, figures one by one. `layoutPin` is left out: the form always shows the layout. */
export function slideNotations(slide: SlideIR): NotationUse[] {
  const out: NotationUse[] = [];
  for (const p of slide.placeholders) {
    if (hasText(p)) out.push({ id: textNotation(slide, p.idx), idx: p.idx });
  }
  slideFigures(slide).forEach((f, figure) => {
    out.push({ id: figureNotation(f), figure });
    if (f.kind === "table" && f.highlights?.length) out.push({ id: "highlight", figure });
    if ("marks" in f && f.marks?.length) out.push({ id: "marks", figure });
  });
  if (slide.image?.behind) {
    out.push({ id: "image" });
    if (slide.image.marks?.length) out.push({ id: "marks" });
  }
  if (slide.arrange) out.push({ id: "arrange" });
  if (slide.columnWidths && !isGroupedSlide(slide)) out.push({ id: "columnWidths" });
  if (slide.sectionBreak) out.push({ id: "section" });
  const marker = slideMarker(slide);
  if (marker) out.push({ id: marker });
  if (slide.currentSteps?.length) out.push({ id: "currentSteps" });
  if (slide.notes?.length) out.push({ id: "notes" });
  if (slide.derived === "toc") out.push({ id: "toc" });
  return out;
}

/** Where the caret goes in `md` (this slide's own Markdown, as the serializer wrote it) to edit `use`.
 *  A fence → its first content line; the notes → the line under the marker. Not found → 0 (the top). */
export function notationOffset(slide: SlideIR, md: string, use: NotationUse): number {
  const find = (s: string | undefined, skipLines = 0): number => {
    if (!s) return 0;
    let at = md.indexOf(s);
    if (at < 0) return 0;
    for (let k = 0; k < skipLines; k++) at = md.indexOf("\n", at) + 1;
    return at;
  };
  if (use.figure !== undefined) {
    const figs = slideFigures(slide);
    const f = figs[use.figure];
    if (!f) return 0;
    const src = figureMd(f);
    // Two identical figures: the n-th one is the n-th occurrence.
    const nth = figs.slice(0, use.figure).filter((g) => figureMd(g) === src).length;
    let at = md.indexOf(src);
    for (let k = 0; k < nth && at >= 0; k++) at = md.indexOf(src, at + src.length);
    if (at < 0) return 0;
    if (use.id === "marks" && "marks" in f && f.marks?.length) return at + src.lastIndexOf(f.marks.map(markLine).join("\n"));
    if (use.id === "highlight" && f.kind === "table" && f.highlights?.length) return at + src.indexOf(f.highlights.map(highlightLine).join("\n"));
    return src.startsWith("```") ? at + src.indexOf("\n") + 1 : at;
  }
  switch (use.id) {
    case "arrange": return find(slide.arrange && arrangeLine(slide.arrange));
    case "columnWidths": return find(columnLine(slide.columnWidths?.find((w) => w !== null)));
    case "section": return find("<!-- section -->");
    case "statement": case "quote": return find(markerLine(use.id));
    case "currentSteps": return find(`<!-- ${slide.groupKind ?? "step"} * -->`);
    case "notes": {
      const at = md.lastIndexOf(notesLines(slide).join("\n").trimEnd());
      return at < 0 ? 0 : at + "\n<!-- note -->\n".length;
    }
    case "fieldRow": {
      const text = use.idx && fieldRowLines({ ...slide, placeholders: slide.placeholders.filter((p) => p.idx === use.idx) })[0];
      return find(text || undefined);
    }
    case "text": case "group": return find(use.idx && getPlaceholderText(slide, use.idx)?.split("\n").find((l) => l.trim()));
    default: return 0; // toc is the whole slide; the behind image and the pin have their own inputs
  }
}
