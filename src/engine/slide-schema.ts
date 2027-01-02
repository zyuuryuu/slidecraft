/**
 * slide-schema.ts — SlideIR type definitions for Markdown → PPTX pipeline.
 *
 * SlideIR is the intermediate representation between parsed Markdown
 * and PPTX generation. Each SlideIR represents one slide with its
 * layout selection and placeholder text content.
 */

import { z } from "zod";

// ── Layout names (matching the 30-layout template) ──

export const LAYOUT_NAMES = [
  "Title.1Title.Single",
  "Title.1Title.Single+1Meta",
  "Title.1Title.Single+1Summary",
  "Section.1Title.Single",
  "SectionNav.1Title.Single",
  "SectionBreak.1Title.Single",
  "Content.1Body.Single",
  "Content.1Body.Single+1Notes",
  "Content.1Body.Single+1Source",
  "Content.1Body.Single+1Callout",
  "Column.2Body.Equal",
  "Column.2Body.MainSub",
  "Column.3Body.Equal",
  "KPI.1Value.Single",
  "KPI.2Value.Equal",
  "KPI.3Value.Equal",
  "KPI.4Value.Grid",
  "Chart.1Chart.Single",
  "Chart.1Chart.Single+1Analysis",
  "Chart.2Chart.Equal",
  "Table.1Table.Single+1Source",
  "Table.1Table.Single+1Notes",
  "Compare.2Option.Versus",
  "Compare.1Matrix.Single",
  "Process.4Step.Sequential",
  "Process.3Step.Sequential",
  "Summary.1Agenda.Single",
  "Summary.2Block.Equal",
  "Closing.1Message.Single",
  "Closing.1Steps.Single+1Notes",
  "SectionNav.1TitleList.Single",
  // #593 (#580 段 2-a): スタイル別の共通構造（template-layout-library-style.ts）
  "Statement.1Message.Single",
  "Quote.1Message.Single+1Attribution",
  "Closing.1CTA+1Contact",
] as const;

export type LayoutName = (typeof LAYOUT_NAMES)[number];

// ── Inline text segment (bold/italic; code/strike/link since #393 — parsed by md-inline.ts) ──

export const InlineSegmentSchema = z.object({
  text: z.string(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  code: z.boolean().optional(), // `x` — markers dropped; rendered as plain text (no pinned font)
  strike: z.boolean().optional(), // ~~x~~
  href: z.string().optional(), // [text](url) — http(s)/mailto only; exported as <a:hlinkClick>
});

export type InlineSegment = z.infer<typeof InlineSegmentSchema>;

// ── A paragraph: array of inline segments ──

export const ParagraphSchema = z.object({
  segments: z.array(InlineSegmentSchema).min(1),
  bullet: z.boolean().optional(),
  heading: z.boolean().optional(), // a `### …` group heading (card/step) — the group's title line
  // Nested-bullet depth (#103): 0-3, omitted = 0 (flat — existing decks stay byte-identical since
  // the field is simply absent). Only meaningful on a `bullet` paragraph.
  level: z.number().int().min(0).max(3).optional(),
  // Numbered list item (#394): `1.` / `1)` in Markdown → buAutoNum in PPTX. Omitted = unordered, so
  // existing decks stay byte-identical. Only meaningful on a `bullet` paragraph (like `level`).
  ordered: z.boolean().optional(),
});

export type Paragraph = z.infer<typeof ParagraphSchema>;

// ── Placeholder content ──

export const PlaceholderContentSchema = z.object({
  idx: z.string(), // placeholder idx as string ("0", "1", "15", etc.)
  paragraphs: z.array(ParagraphSchema),
});

export type PlaceholderContent = z.infer<typeof PlaceholderContentSchema>;

// #1325: how many paragraphs of the text it shares a column (or the body) with were written above a figure; the rest was
// written below it and is drawn there. Absent = all of them (read it through text-above.ts).
const TextAboveSchema = z.number().int().min(0).optional();

// ── Diagram block (embedded in a slide) ──

export const DiagramBlockSchema = z.object({
  yaml: z.string(), // raw YAML for DiagramSpec (type: "diagram")
  placeholderIdx: z.string(), // which placeholder to replace with diagram
  marks: z.array(z.lazy(() => FigureMarkSchema)).optional(), // #858: red circle / box over nodes; absent = none
  textAbove: TextAboveSchema,
});

export type DiagramBlock = z.infer<typeof DiagramBlockSchema>;

export const MermaidBlockSchema = z.object({
  mermaid: z.string(), // raw Mermaid syntax
  placeholderIdx: z.string(),
  svgCache: z.string().optional(), // pre-rendered SVG (set by UI before PPTX generation)
  marks: z.array(z.lazy(() => FigureMarkSchema)).optional(), // #858: over nodes of a native-convertible type
  textAbove: TextAboveSchema,
});

export type MermaidBlock = z.infer<typeof MermaidBlockSchema>;

// ── Table block (embedded in a slide) ──

// One emphasis inside a table, written `<!-- highlight: … -->` right below it (table-highlight.ts, ADR-0050): a
// tinted column, row or cell in one of the theme's accents. Rows and columns are 1-based, the header is row 1.
export const TableHighlightSchema = z.object({
  col: z.number().int().min(1).optional(),
  row: z.number().int().min(1).optional(),
  cell: z.lazy(() => MarkCellSchema).optional(), // a cell / range by position
  text: z.string().optional(), // a cell by its text
  color: z.enum(["accent1", "accent2", "accent3", "accent4", "accent5", "accent6"]).optional(), // absent = accent1
  style: z.enum(["scale", "bar"]).optional(), // ADR-0052: shade the cells by value / draw a bar beside each number; absent = emphasis
  good: z.enum(["high", "low"]).optional(), // with a style: which end is the good one (the other is red); absent = the values say nothing about it
}).refine((h) => [h.col, h.row, h.cell, h.text].filter((v) => v !== undefined).length === 1, {
  message: "highlight は場所（col / row / cell / text）を 1 つだけ指定します",
});
export type TableHighlight = z.infer<typeof TableHighlightSchema>;

export const TableBlockSchema = z.object({
  rows: z.array(z.array(z.string())), // [ [h1,h2], [a,b], ... ] — first row is the header when `header`
  header: z.boolean().default(true),
  // The separator row's `:--` / `:-:` / `--:` per column ("auto" = `---`: numbers right, the rest left). Absent = all auto.
  align: z.array(z.enum(["auto", "left", "center", "right"])).optional(),
  highlights: z.array(TableHighlightSchema).optional(), // tinted columns / rows / cells (ADR-0050); absent = none
  placeholderIdx: z.string().default("1"), // which BODY region the table fills
  marks: z.array(z.lazy(() => FigureMarkSchema)).optional(), // #858: red circle / box over cells; absent = none
  textAbove: TextAboveSchema,
});

export type TableBlock = z.infer<typeof TableBlockSchema>;

// ── Code / log block (embedded in a slide) ──

export const CodeBlockSchema = z.object({
  content: z.string(), // raw code/log text (newlines preserved), rendered monospace
  lang: z.string().optional(), // fence language hint (yaml/python/log/…), for future highlighting
  placeholderIdx: z.string().default("1"), // which BODY region the code fills
  textAbove: TextAboveSchema,
});

export type CodeBlock = z.infer<typeof CodeBlockSchema>;

// ── Image block (embedded in a slide) ──

// A manual geometry override (inches on the 13.33×7.5 slide). Absent → the image fills its bound
// placeholder box (the default). Present → the image is fine-tuned to this exact rect.
export const ImageRectSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});
export type ImageRect = z.infer<typeof ImageRectSchema>;

/** Cap on an embedded image's data-URI string (~12 MB image after base64) — bounds a data-URI DoS. */
export const MAX_IMAGE_DATA_URI = 16 * 1024 * 1024;

/** A SAFE embedded-image src: a self-contained `data:image/…` URI within the size cap. Images are
 *  ALWAYS data URIs by design (portable decks), so this ALLOWLIST rejects the XSS vectors an arbitrary
 *  string allowed — `javascript:` / `vbscript:` / `http(s):` / `file:` / `data:text/html` — plus a
 *  giant blob. Exported so md-slide-parser can DROP an unsafe src instead of embedding it (M6). */
export function isSafeImageSrc(src: string): boolean {
  return /^data:image\//i.test(src) && src.length <= MAX_IMAGE_DATA_URI;
}

// ── Emphasis marks over a figure (#858, ADR-0044 D3) ──

// A red circle / box drawn OVER a figure, written `<!-- mark: … -->` right after the figure (figure-marks.ts).
// It says WHERE in one of two ways, never both:
//  - by TARGET: a table cell (`cell=3,2`, a range `cell=2,1:2,3`, or the cell's text `cell="売上"`), or a
//    diagram node (`node=db`) — placed from the same geometry the figure is drawn with, so it cannot drift;
//  - by PERCENT of the box the figure is actually drawn in (an image's fitted rect): x/y/w/h, so it keeps
//    pointing at the same spot when the template or box size changes.
export const MarkCellSchema = z.object({
  row: z.number().int().min(1), // 1-based, the header row is row 1
  col: z.number().int().min(1),
  row2: z.number().int().min(1).optional(), // inclusive range end
  col2: z.number().int().min(1).optional(),
});
export const FigureMarkSchema = z.object({
  shape: z.enum(["circle", "rect"]),
  x: z.number().optional(), // left, % of the figure's drawn width
  y: z.number().optional(), // top, % of its drawn height
  w: z.number().positive().optional(),
  h: z.number().positive().optional(),
  cell: MarkCellSchema.optional(), // a table cell / range by position
  text: z.string().optional(), // a table cell by its text
  node: z.string().optional(), // a diagram node by its id
  label: z.string().optional(), // short note in a chip beside the mark, with an arrow to it
}).refine((m) => [m.x, m.y, m.w, m.h].every((v) => v !== undefined) !== !!(m.cell || m.text !== undefined || m.node), {
  message: "mark は位置（x/y/w/h の 4 つ）か対象（cell / text / node）のどちらか一方で指定します",
});
export type FigureMark = z.infer<typeof FigureMarkSchema>;

export const ImageBlockSchema = z.object({
  // data URI (data:image/…;base64,…) — self-contained so the deck stays portable AND an untrusted
  // string can't inject an active-content src into <img> / exported HTML (M6, ADR-0016 addendum).
  src: z.string().refine(isSafeImageSrc, { message: "画像 src は data:image のデータ URI のみ（サイズ上限内）" }),
  alt: z.string().default(""),
  placeholderIdx: z.string().default("1"), // which BODY region the image fills
  rect: ImageRectSchema.optional(), // manual size/position override (inches); absent = fill placeholder box
  fit: z.enum(["contain", "cover"]).optional(), // contain (default, letterbox) | cover (fill + crop)
  aspect: z.number().optional(), // intrinsic w/h, measured at insert — enables aspect-lock + correct cover crop
  // BACKMOST layer: render the image BEHIND all placeholder shapes (a <p:pic> at the front of the
  // spTree — NOT the slide background <p:bg>) so existing text/figures stay on top and aren't replaced.
  // Absent/false = a body figure that occupies its placeholder (the default). Defaults to the full slide.
  behind: z.boolean().optional(),
  // #858: emphasis marks over the (body) image. Absent = none, so existing decks stay byte-identical.
  marks: z.array(FigureMarkSchema).optional(),
  textAbove: TextAboveSchema,
});

export type ImageBlock = z.infer<typeof ImageBlockSchema>;

// ── Figure list (#392: more than one visual per slide) ──

// One body visual, tagged by kind — the existing block's own fields (incl. placeholderIdx) + `kind`.
export const FigureBlockSchema = z.discriminatedUnion("kind", [
  DiagramBlockSchema.extend({ kind: z.literal("diagram") }),
  MermaidBlockSchema.extend({ kind: z.literal("mermaid") }),
  TableBlockSchema.extend({ kind: z.literal("table") }),
  CodeBlockSchema.extend({ kind: z.literal("code") }),
  ImageBlockSchema.extend({ kind: z.literal("image") }),
]);

export type FigureBlock = z.infer<typeof FigureBlockSchema>;
export type FigureKind = FigureBlock["kind"];

// ── Single slide IR ──

export const SlideIRSchema = z.object({
  layout: z.string(), // layout name or "auto"
  placeholders: z.array(PlaceholderContentSchema),
  diagram: DiagramBlockSchema.optional(), // embedded diagram (DiagramSpec YAML → PptxGenJS shapes)
  mermaidBlock: MermaidBlockSchema.optional(), // embedded mermaid (raw syntax → SVG image in PPTX)
  table: TableBlockSchema.optional(), // embedded table (GFM Markdown → native OOXML table)
  code: CodeBlockSchema.optional(), // embedded code/log (```lang fence → monospace body)
  image: ImageBlockSchema.optional(), // embedded image (![alt](data URI) → <img> / PPTX pic)
  // #392: ALL body visuals in source order — present only when there are ≥2 (absent = the singular
  // fields above say everything, so single-visual decks stay byte-identical). The singular fields keep
  // the FIRST visual of each kind (read compat). Read the list via slide-figures.slideFigures (R8).
  figures: z.array(FigureBlockSchema).optional(),
  // `<!-- card/step/kpi/compare -->` groups → layout hint。compare（#396）・beforeAfter（#402: `<!-- before -->`/`<!-- after -->`）は optional の enum 追加。
  // statement / quote（#593・R4 統括承認）は名前に反してグループではない: 区切り記号でなくスライド属性マーカー
  // （`<!-- statement -->`/`<!-- quote -->`）で、選択のヒントとしてここに相乗りする。グループかどうかは
  // slide-markers.isGroupedSlide で判定する。expandGroups はグループ型レイアウトのときだけ動くので影響しない。
  groupKind: z.enum(["card", "step", "kpi", "compare", "beforeAfter", "statement", "quote"]).optional(),
  // `<!-- step * -->` 現在ステップ、card・compare なら目立たせる 1 つ（#401）: 1 始まりのグループ序数（昇順）。無印なら欠落＝byte-identical
  currentSteps: z.array(z.number().int().min(1)).optional(),
  notes: z.array(ParagraphSchema).optional(), // `<!-- note -->` 以降のスピーカーノート（ADR-0032 D1、R4 承認済み）
  sectionBreak: z.boolean().optional(), // `<!-- section -->` 章境界の宣言（ADR-0032 D2、R4 承認済み）— 章一覧は毎回スキャン導出（R8）
  // `<!-- arrange: stack|fill -->`（#855・ADR-0044 D2）: 本文と図・表 1 つを 1 枠に上下（stack）／空いた場所（fill）で
  // 並べる。無印＝横並び（side）で欠落＝byte-identical。適用の判定は figure-placement.slideArrange（R8）
  arrange: z.enum(["stack", "fill"]).optional(),
  // `<!-- col width=40% -->`: 列ごとの幅（%・左から順。null = 書いていない列）。1 つも書かなければ欠落＝byte-identical。
  // 幅の割り当ては column-widths.ts（R8）
  columnWidths: z.array(z.number().min(10).max(90).nullable()).optional(),
  derived: z.literal("toc").optional(), // `<!-- toc -->` 派生スライド。内容は常に再導出し md へはマーカー 1 行のみ書き戻す
  sourceLineStart: z.number().optional(), // for editor↔preview linking
  sourceLineEnd: z.number().optional(),
});

export type SlideIR = z.infer<typeof SlideIRSchema>;

// ── Deck IR (the full presentation) ──

export const DeckIRSchema = z.object({
  template: z.string().optional(), // template PPTX filename
  slides: z.array(SlideIRSchema).min(1),
});

export type DeckIR = z.infer<typeof DeckIRSchema>;

// ── Layout index lookup ──

export function layoutIndex(name: string): number {
  const idx = LAYOUT_NAMES.indexOf(name as LayoutName);
  if (idx === -1) {
    throw new Error(`Unknown layout: ${name}`);
  }
  return idx + 1; // 1-based (slideLayout1.xml, etc.)
}
