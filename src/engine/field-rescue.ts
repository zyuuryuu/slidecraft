/**
 * field-rescue.ts — #597 (#580 段 2-e): the FIXED fallback for a field row / cover Category that the
 * resolved layout has NO slot for. Before this, such a row was reported unbound (warn) and dropped
 * from the output; now it is drawn at a decided place and reported as an info (never-silent):
 *
 *   - `Category:` on a cover (ctrTitle layout) → one extra line at the END of the subtitle box
 *     (the subtitle box gets the category alone when the slide has no subtitle);
 *   - a subtitle → a line above the content, or the free body box (decided by subtitle-band.ts, #1110);
 *   - `Source:`  → a small note ("出典：…", NOTE_FONT_PT; as many lines as it needs, source-note.ts) right UNDER the slide's content
 *     area — the same band a template's own 出典 slot occupies (公文書高密度: 8.5pt just below the
 *     body). A drawn text box, so it also works when a table/figure replaces the only body box;
 *   - `Kicker:`  → a small line above the title (kicker-line.ts, #1335); no room there → the row stays unbound (warn);
 *   - `Takeaway:` → a bold line at the HEAD of the slide's first text body; on a visual-only slide a bold
 *     line above the visuals, which give up its height, and on a slide with several text columns a bold line under
 *     the title or across the columns (takeaway-band.ts #973, takeaway-columns.ts #1266). None possible (a grouped
 *     card/KPI slide with no free height) → no rescue: the row stays unbound (warn).
 *
 * Render-only: the SlideIR is never rewritten, so the row stays a row (serializer round-trip, editor
 * field map untouched) and BindingPlan.unbound still lists it — `rescued` says where it was drawn.
 * ONE planner for every consumer (R8): export (placeholder-filler), preview (SlideCard) and the
 * diagnostics (slideBindingPlan → deck-diagnostics) all call planFieldRescue on the same render map.
 * Do-no-harm: it only looks at row content that binding left unplaced, so a template that HAS the
 * slot (or a deck without rows) gets an empty plan → byte-identical output.
 *
 * Pure logic (R2). Must not import placeholder-binding (that module is upstream of visual-placement).
 */
import type { SlideIR, PlaceholderContent, Paragraph, ImageRect } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { placeholderRole, slideIdxRole } from "./template-catalog";
import { fieldSlotOf } from "./field-rows";
import { figureAt, SLIDE_IN } from "./visual-placement";
import { CAPTION_H, CAPTION_COLOR } from "./image-caption";
import { slideFigures } from "./slide-figures";
import { NOTE_FONT_PT, noteSize, sourceNoteText } from "./source-note";
import { layoutBlockBox } from "./layout-block-paint";
import { kickerLine } from "./kicker-line";
import { BODY_FONT_XML, escXml } from "./md-to-ooxml";

export { NOTE_FONT_PT, NOTE_H } from "./source-note";

export type RescueKind = "subtitle" | "category" | "callout" | "source" | "kicker" | "sticker" | "tracker";
export type RescueVia = "free-box" | "title-below" | "subtitle-tail" | "body-head" | "band" | "note" | "above-title" | "strip";

export interface FieldRescue {
  kind: RescueKind;
  via: RescueVia;
  /** The row content (the ORIGINAL SlideIR object). */
  content: PlaceholderContent;
  /** Text routes: the layout placeholder the line was merged into. */
  phIdx?: string;
  /** The body it was merged into is one of several columns: the row reads as that column's own (#1266). */
  inColumn?: true;
}

export interface FieldNote {
  text: string;
  rect: ImageRect;
  fontPt: number;
  color: string;
  bold?: boolean;
  /** The text takes, or may take, several lines. */
  wrap?: boolean;
  /** Absent = left. The kicker line follows the title. */
  align?: "ctr" | "r";
}

export interface RescuePlan {
  rescues: FieldRescue[];
  /** #1335: the Kicker line above the title. */
  kicker?: FieldNote;
  note?: FieldNote;
  /** #973: the Takeaway line above the visuals. */
  band?: FieldNote;
  /** #1325: boxes that draw the last `tail` paragraphs of box `from`, written below a figure (text-below). */
  below?: { idx: string; from: string; tail: number }[];
  /** #1110: the subtitle line above the content (below the title, above `band`). */
  subtitle?: FieldNote;
}

const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("").trim();
const nonBlank = (c: PlaceholderContent) => c.paragraphs.some((p) => textOf(p) !== "");
const valueOf = (c: PlaceholderContent) => c.paragraphs.map(textOf).filter((t) => t !== "").join(" / ");
const isChrome = (ph: PlaceholderInfo) => ph.inferredFunction === "chrome";

/**
 * Plan the rescue of every unplaced Category/Source/Takeaway row of `slide` on `layout`, given the
 * render map the caller already bound (bindContentByRole / expandGroups — the export's own dispatch).
 */
export function planFieldRescue(
  slide: SlideIR,
  layout: LayoutInfo,
  bound: ReadonlyMap<string, PlaceholderContent>,
): RescuePlan {
  const phs = layout.placeholders;
  const hasCtrTitle = phs.some((p) => p.type.toLowerCase().includes("ctrtitle"));
  const placed = new Set(bound.values());
  const unplaced = (idx: string) => slide.placeholders.find((c) => c.idx === idx && !placed.has(c) && nonBlank(c));
  const phByIdx = new Map(phs.map((p) => [p.idx, p] as const));
  const originals = new Set(slide.placeholders);
  const occupied = figureAt(slide, phs);
  const rescues: FieldRescue[] = [];

  // Subtitle → the place subtitle-band gave it on this slide's layout (#1110, #128).
  const sub = layout.subtitleBand;
  if (sub) rescues.push("phIdx" in sub ? { kind: "subtitle", via: "free-box", content: sub.content, phIdx: sub.phIdx } : { kind: "subtitle", via: "title-below", content: sub.content });
  const subtitle = sub && "rect" in sub ? { text: valueOf(sub.content), rect: sub.rect, fontPt: sub.fontPt, color: sub.color, wrap: true } : undefined;

  // Category → the cover's subtitle box (the only cover-wide text line below the title).
  const category = hasCtrTitle ? unplaced("10") : undefined;
  const subtitlePh = phs.find((p) => placeholderRole(p) === "subtitle" && !isChrome(p));
  const subtitleBox = subtitlePh?.idx ?? (sub && "phIdx" in sub ? sub.phIdx : undefined); // #128: or the box that took the subtitle
  if (category && subtitleBox) rescues.push({ kind: "category", via: "subtitle-tail", content: category, phIdx: subtitleBox });

  // Takeaway → the first TEXT body the slide's own body content landed in (not under a visual).
  const callout = unplaced("callout");
  const bodyPh = [...bound.entries()]
    .filter(([idx, c]) => originals.has(c) && !hasCtrTitle && slideIdxRole(c.idx, false) === "body" && !occupied.has(idx) && !isChrome(phByIdx.get(idx)!))
    .map(([idx]) => idx)
    .sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  if (callout && bodyPh && !layout.takeawayBand) rescues.push({ kind: "callout", via: "body-head", content: callout, phIdx: bodyPh, ...(slide.placeholders.filter((c) => /^[1-9]$/.test(c.idx) && nonBlank(c)).length > 1 ? { inColumn: true as const } : {}) });
  const at = callout ? layout.takeawayBand : undefined;
  const band = callout && at ? { text: valueOf(callout), rect: at.rect, fontPt: at.fontPt, color: at.color, bold: true, wrap: true } : undefined;
  if (callout && band) rescues.push({ kind: "callout", via: "band", content: callout });

  // Source → a note under the content area (the boxes that draw body text, group cells or a visual).
  const source = unplaced("source");
  const note = source ? sourceNote(slide, phs, bound, originals, occupied, source, layout) : undefined;
  if (source && note) rescues.push({ kind: "source", via: "note", content: source });

  const kickerRow = unplaced("kicker");
  const kicker = kickerRow && kickerLine(valueOf(kickerRow), layout, bound);
  if (kickerRow && kicker) rescues.push({ kind: "kicker", via: "above-title", content: kickerRow });

  // Sticker / Tracker → the line at the top right (top-strip.ts): their own place on every template. Whether it
  // has room on this page is planTopStrip's to say, and the diagnostics report what has none (#1301).
  for (const kind of ["sticker", "tracker"] as const) {
    const row = unplaced(kind);
    if (row) rescues.push({ kind, via: "strip", content: row });
  }

  const below = phs.flatMap((p) => (p.belowOf ? [{ idx: p.idx, from: p.belowOf.idx, tail: p.belowOf.tail }] : []));
  return { rescues, ...(kicker ? { kicker } : {}), ...(below.length ? { below } : {}), ...(note ? { note } : {}), ...(band ? { band } : {}), ...(subtitle ? { subtitle } : {}) };
}

function sourceNote(
  slide: SlideIR,
  phs: readonly PlaceholderInfo[],
  bound: ReadonlyMap<string, PlaceholderContent>,
  originals: ReadonlySet<PlaceholderContent>,
  occupied: ReturnType<typeof figureAt>,
  source: PlaceholderContent,
  { sourceGap: gap = 0, sourceLeft, sourceRight }: Pick<LayoutInfo, "sourceGap" | "sourceLeft" | "sourceRight">,
): FieldNote | undefined {
  // A content box = one a visual occupies, or one that receives non-meta text (a body original, or a
  // group cell — group cells are copies, so they are never in `originals`). Title/subtitle/meta stay out.
  const isMetaOriginal = (c: PlaceholderContent) => originals.has(c) && slideIdxRole(c.idx, false) !== "body" && slideIdxRole(c.idx, false) !== "other";
  const contentPhs = phs.filter((p) => !isChrome(p) && !fieldSlotOf(p) && (occupied.has(p.idx) || p.belowOf || (bound.has(p.idx) && !isMetaOriginal(bound.get(p.idx)!))));
  if (contentPhs.length === 0) return undefined;
  const boxes = contentPhs.map((p) => p.style);
  // #1224: where the text of these boxes starts, under a figure or a table too: that is where the title's text stands.
  const x = sourceLeft ?? Math.min(...contentPhs.map((p) => layoutBlockBox(p).x));
  const right = sourceRight ?? Math.max(...boxes.map((b) => b.x + b.w));
  let bottom = Math.max(...boxes.map((b) => b.y + b.h));
  // #399 an image's alt caption already sits under a body-figure image — stack the note below it (any
  // body image, #392 段 3: a caption on the 2nd image only must not be overlapped either).
  if (slideFigures(slide).some((f) => f.kind === "image" && f.alt.trim())) bottom += CAPTION_H;
  const w = right - x;
  const text = sourceNoteText(slide, source);
  // Color: the template's text color for the content area (reads on a dark panel too), like #399's caption — of the box
  // the note sits under, not the first one: a Before/After heading is white text on its own band, invisible down here.
  const nearest = boxes.reduce((a, b) => (b.y + b.h > a.y + a.h ? b : a));
  const { lines, h } = noteSize(text, w);
  const y = Math.max(0, Math.min(bottom + gap, SLIDE_IN.h - h));
  return { text, rect: { x, y, w, h }, fontPt: NOTE_FONT_PT, color: nearest.fontColor || CAPTION_COLOR, ...(lines > 1 ? { wrap: true } : {}) };
}

const boldPara = (p: Paragraph): Paragraph => ({ segments: p.segments.map((s) => ({ ...s, bold: true })) });
const plainPara = (p: Paragraph): Paragraph => ({ segments: p.segments });

/** The render map with the text-route rescues merged in (copies — the bound originals are untouched).
 *  Returns `bound` itself when nothing was rescued by text, so row-less slides take no new path. */
export function applyFieldRescue(
  bound: Map<string, PlaceholderContent>,
  plan: RescuePlan,
): Map<string, PlaceholderContent> {
  const text = plan.rescues.filter((r) => r.phIdx !== undefined);
  if (text.length === 0 && !plan.below) return bound;
  const out = new Map(bound);
  for (const r of text) {
    const idx = r.phIdx!;
    const cur = out.get(idx);
    const extra = r.content.paragraphs.filter((p) => textOf(p) !== "");
    const paragraphs = r.via === "body-head"
      ? [...extra.map(boldPara), ...(cur?.paragraphs ?? [])]
      : [...(cur?.paragraphs ?? []), ...extra.map(plainPara)];
    out.set(idx, { idx: cur?.idx ?? idx, paragraphs });
  }
  for (const { idx, from, tail } of plan.below ?? []) {
    const cur = out.get(from);
    if (!cur) continue;
    out.set(from, { ...cur, paragraphs: cur.paragraphs.slice(0, -tail) });
    out.set(idx, { idx: cur.idx, paragraphs: cur.paragraphs.slice(-tail) });
  }
  return out;
}

/** A field note (source / Takeaway line) as a PPTX text box. Zero insets so the text sits exactly where the preview draws it. */
export function fieldNoteShapeXml(shapeId: number, note: FieldNote): string {
  const EMU = (inches: number) => Math.round(inches * 914400);
  const r = note.rect;
  return `<p:sp>`
    + `<p:nvSpPr><p:cNvPr id="${shapeId}" name="FieldNote"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${EMU(r.x)}" y="${EMU(r.y)}"/><a:ext cx="${EMU(r.w)}" cy="${EMU(r.h)}"/></a:xfrm>`
    + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>`
    + `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/>`
    + `<a:p><a:pPr algn="${note.align ?? "l"}"/><a:r><a:rPr lang="ja-JP" sz="${Math.round(note.fontPt * 100)}"${note.bold ? ` b="1"` : ""} dirty="0">`
    + `<a:solidFill><a:srgbClr val="${note.color}"/></a:solidFill>${BODY_FONT_XML}</a:rPr><a:t>${escXml(note.text)}</a:t></a:r></a:p>`
    + `</p:txBody></p:sp>`;
}


const ROW_NAME: Record<RescueKind, string> = { subtitle: "副題", category: "Category", callout: "Takeaway", source: "Source", kicker: "Kicker", sticker: "Sticker", tracker: "Tracker" };
const WHERE: Record<RescueVia, string> = {
  "free-box": "空いている本文の枠に入れて",
  "title-below": "題名の下、内容の上に 1 行として",
  "subtitle-tail": "副題の末尾に 1 行足して",
  "body-head": "本文の先頭に太字の 1 行として",
  band: "図・表や列の外に太字の 1 行として",
  note: "内容の下に小さな出典行として",
  "above-title": "題名の上に小さな行として",
  strip: "ページの右上に",
};

/** The `field-row-rescued` (info) message for one rescue — names the row and where it was drawn. */
export function rescueMessage(r: FieldRescue, layoutName: string): string {
  return `${ROW_NAME[r.kind]}: ${r.kind === "subtitle" ? "" : "行の"}専用枠がこのレイアウト（${layoutName}）に無いため、${r.inColumn ? "1 つ目の列の先頭に太字の 1 行として" : WHERE[r.via]}出力します（専用枠のあるテンプレートではその枠に入ります）${r.inColumn ? "。列の外に空きがありません。結論を短くすると、列の外に入ることがあります" : ""}`;
}
