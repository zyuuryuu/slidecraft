/**
 * group-binding.ts — the SEPARATE grouped-layout FILL path (card / step / kpi / compare).
 * Design: docs/design/grouped-layout-binding.md.
 *
 * Geometric DETECTION lives in ./group-layout (type-only deps, so template-catalog can import it
 * without a runtime cycle). This module adds the BINDING (expandGroups), which value-imports
 * bindContentByRole. It NEVER modifies slideIdxRole / placeholderRole / buildFieldMap, and only fires
 * when slide.groupKind is set AND the layout is grouped — non-grouped slides go through
 * bindContentByRole exactly as before (ADR-0011 1:1 preserved). Pure logic (R2).
 */
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import type { SlideIR, PlaceholderContent, Paragraph } from "./slide-schema";
import { takesMark } from "./md-separators";
import { isGroupedSlide } from "./slide-markers";
import { bindContentByRole, resolveBinding, isBlankParagraphs, type BindingPlan, type ContentRef, type PlaceholderRef } from "./placeholder-binding";
import { slideIdxRole, placeholderRole } from "./template-catalog";
import { detectGroups, bakedText, kpiValueSlot } from "./group-layout";
import { planFieldRescue } from "./field-rescue";
import { columnOrdinals } from "./figure-placement";
import { isTightLine } from "./title-fit";
import { kpiValueIndex } from "./kpi-value-line";
import { splitHeadingIcon, headingIconGeometry, columnBox, frameAround, panelFrame, unionBox, emptyOverlay, type GroupOverlay } from "./group-overlay";

export { detectGroups, isGroupedLayout } from "./group-layout";
export type { GroupSlot, GroupSlotRole, GroupLayoutShape } from "./group-layout";

/**
 * Editor plan for a grouped slide: the META placeholders (title/date/… — still edited via buildFieldMap)
 * and the layout's column count. The editor shows one GROUP field (content idx 1..N) per column instead
 * of buildFieldMap over the per-group cells. Null when the slide isn't grouped or the layout isn't a
 * group layout → the editor keeps its normal buildFieldMap path (1:1 untouched).
 */
export function groupEditorPlan(slide: SlideIR, layout: LayoutInfo): { metaPhs: PlaceholderInfo[]; columns: number } | null {
  const shape = detectGroups(layout);
  if (!shape || !isGroupedSlide(slide)) return null;
  const groupPhIdxs = new Set(shape.groups.flat().map((s) => s.phIdx));
  return { metaPhs: layout.placeholders.filter((p) => !groupPhIdxs.has(p.idx)), columns: shape.groups.length };
}

/**
 * Fill a grouped layout from a Slice-A SlideIR (groupKind + placeholders idx 1..N, each = [heading] +
 * body paras). Returns the SAME Map<layoutPhIdx, PlaceholderContent> shape as bindContentByRole, so the
 * preview + export loops consume it unchanged. Empty when the slide isn't grouped or the layout isn't a
 * group layout (the caller falls back to bindContentByRole).
 *
 * CRITICAL (1:1 non-breakage): title/subtitle/meta are bound by calling bindContentByRole on a
 * NON-GROUP subset (group content idx 1-9 removed, group placeholders removed) — so the canonical binder
 * never encounters a group cell (idx13-24) nor group content, and runs byte-identical.
 */
export function expandGroups(slide: SlideIR, layout: LayoutInfo): Map<string, PlaceholderContent> {
  return planGroupCells(slide, layout).content;
}

/**
 * The decorations drawn beside the grouped cells (#400 heading icons / #401 current-step frame) — from
 * the SAME single pass as expandGroups (planGroupCells), so an icon is placed exactly where its token
 * was stripped. Empty for a slide with neither (→ those decks take no new path, byte-identical).
 * On a layout of plain columns (Column.3Body) a marked item gets the frame too, along the panel of its column
 * or around the column.
 */
export function groupCellOverlay(slide: SlideIR, layout: LayoutInfo): GroupOverlay {
  if (detectGroups(layout)) return planGroupCells(slide, layout).overlay;
  const marked = takesMark(slide.groupKind) ? slide.currentSteps ?? [] : [];
  const items = new Set(slide.placeholders.filter((c) => marked.includes(Number(c.idx))));
  const overlay = emptyOverlay();
  if (items.size) for (const [phIdx, content] of bindContentByRole(slide, layout.placeholders)) {
    const ph = layout.placeholders.find((p) => p.idx === phIdx);
    if (ph && items.has(content)) overlay.frames.push(panelFrame(layout.decorations, columnBox(ph.style, layout), [ph.style.fontColor]) ?? frameAround([ph.style], 0, ph.style.fontColor));
  }
  return overlay;
}

/** The paragraphs from the first one with text on (#1179). */
function fromText(paragraphs: Paragraph[]): Paragraph[] {
  const first = paragraphs.findIndex((p) => !isBlankParagraphs([p]));
  return first < 0 ? [] : paragraphs.slice(first);
}

/** Bold every run of a current step's heading (#401 — sectionNavParagraphs' "current = bold"). */
const boldRuns = (p: Paragraph): Paragraph => ({ ...p, segments: p.segments.map((s) => ({ ...s, bold: true })) });

/** A plain (non-list) paragraph — drops the list fields that only mean something on a bullet (#638). */
const unbullet = (p: Paragraph): Paragraph => {
  if (!p.bullet) return p;
  const plain = { ...p };
  delete plain.bullet;
  delete plain.level;
  delete plain.ordered;
  return plain;
};

function planGroupCells(slide: SlideIR, layout: LayoutInfo): { content: Map<string, PlaceholderContent>; overlay: GroupOverlay } {
  const out = new Map<string, PlaceholderContent>();
  const overlay = emptyOverlay();
  const shape = detectGroups(layout);
  if (!shape || !isGroupedSlide(slide)) return { content: out, overlay };

  const isGroupIdx = (i: string) => /^[1-9]$/.test(i);
  const groupPhIdxs = new Set(shape.groups.flat().map((s) => s.phIdx));

  // (a) title/subtitle/meta — bindContentByRole on the non-group subset (byte-identical canonical path).
  const metaSlide: SlideIR = { ...slide, placeholders: slide.placeholders.filter((c) => !isGroupIdx(c.idx)) };
  const metaLayoutPhs = layout.placeholders.filter((p) => !groupPhIdxs.has(p.idx));
  for (const [k, v] of bindContentByRole(metaSlide, metaLayoutPhs)) out.set(k, v);

  // (b) group content idx 1..N → column slots (heading / body / chrome).
  // #1140: a column that holds only a visual counts too, so the text beside it keeps its own column.
  const contentGroups = columnOrdinals(slide).map((n): PlaceholderContent => slide.placeholders.find((c) => c.idx === String(n)) ?? { idx: String(n), paragraphs: [] });
  const phByIdx = new Map(layout.placeholders.map((p) => [p.idx, p] as const));
  const n = Math.min(shape.groups.length, contentGroups.length); // overflow → extras dropped (decision ②)
  // #401 frame geometry: each column's panel, or its slot union (slots are detectGroups' picks from this layout).
  const unions = shape.groups.map((g) => columnBox(unionBox(g.map((sl) => phByIdx.get(sl.phIdx)!.style)), layout));
  for (let i = 0; i < n; i++) {
    const col = shape.groups[i];
    const c = contentGroups[i];
    // #401: c.idx is the step's ordinal in the markdown (its separator's position), which is what
    // currentSteps records — the column it lands in can differ when an earlier step is empty.
    const isCurrent = takesMark(slide.groupKind) && !!slide.currentSteps?.includes(parseInt(c.idx));
    let icon: string | undefined;
    const headParas = c.paragraphs.filter((p) => p.heading).map((p, k) => {
      const split = k === 0 ? splitHeadingIcon(p) : null; // #400: the cell's first heading may lead with :icon:
      if (split) icon = split.icon;
      const para = split ? split.paragraph : p;
      return isCurrent ? boldRuns(para) : para;
    });
    // #593: a KPI value box (group-layout markKpiValue) takes the FIRST body paragraph — the number; the
    // rest flows through the heading/body slots below exactly as a value-less group's body would.
    const valueSlot = col.find((s) => s.role === "value");
    const headSlot = col.find((s) => s.role === "heading");
    const bodySlots = col.filter((s) => s.role === "body");
    // #1179: the blank line under a heading that moved to a box of its own is not text. One box for the whole item keeps
    // it. In a KPI it can mean "no number, only a note", so kpiValueIndex says where the number is (#1184).
    const written = c.paragraphs.filter((p) => !p.heading);
    const allBody = shape.kind === "kpi" ? written.slice(kpiValueIndex(written)) : bodySlots.length ? fromText(written) : written;
    const bodyParas = valueSlot ? fromText(allBody.slice(1)) : allBody;
    if (valueSlot && allBody.length) out.set(valueSlot.phIdx, { idx: valueSlot.phIdx, paragraphs: allBody.slice(0, 1) });
    const chromeSlot = col.find((s) => s.role === "chrome");

    // #645: a KPI tile's non-heading lines (ValueDesc / KPI補足 / 補足 — or, on layouts without a description
    // box, the lines that flow into the label slot below: KPI.2/3Value.Equal, KPI.4Value.Grid) are a caption,
    // not a list — unbulleted like the value (#638) so they don't inherit the master's lvl1 glyph. Judged only
    // by the group's kind (group-layout, R8); card / step / compare keep their bullets.
    const slotParas = shape.kind === "kpi" ? bodyParas.map(unbullet) : bodyParas;
    if (headSlot && bodySlots.length === 0) {
      // Single-slot group (#136: Process.NStep/Summary.NBlock-style layouts — one placeholder per group,
      // no separate body box). heading + body paragraphs share that one slot instead of the body half
      // being silently dropped.
      const allParas = [...headParas.map((p) => ({ ...p, heading: false })), ...slotParas];
      if (allParas.length) out.set(headSlot.phIdx, { idx: headSlot.phIdx, paragraphs: allParas });
    } else if (headSlot && headParas.length) {
      out.set(headSlot.phIdx, { idx: headSlot.phIdx, paragraphs: headParas.map((p) => ({ ...p, heading: false })) });
    }
    // #400: the icon goes where the heading actually landed (both branches above put it in headSlot).
    const headPh = headSlot && out.has(headSlot.phIdx) ? phByIdx.get(headSlot.phIdx) : undefined;
    if (icon && headPh) {
      const g = headingIconGeometry(headPh);
      overlay.icons.push({ name: icon, phIdx: headPh.idx, ...g.box, color: headPh.style.fontColor });
      overlay.insets.set(headPh.idx, g.lIns);
    }
    if (isCurrent) {
      const inks = [headPh, ...bodySlots.map((s) => phByIdx.get(s.phIdx)), phByIdx.get(col.find((sl) => sl.role !== "picture")?.phIdx ?? "")].flatMap((p) => (p ? [p.style.fontColor] : []));
      const onPanel = slide.groupKind === "step" ? undefined : panelFrame(layout.decorations, unions[i], inks);
      if (onPanel ?? inks.length) overlay.frames.push(onPanel ?? frameAround(unions, i, inks[0]));
    }

    if (bodySlots.length === 1) {
      if (slotParas.length) out.set(bodySlots[0].phIdx, { idx: bodySlots[0].phIdx, paragraphs: slotParas });
    } else if (bodySlots.length >= 2) {
      // KPI: para0 → 数値枠, para1.. → 補足枠 (fill each slot, spilling extras into the last).
      const buckets: Paragraph[][] = bodySlots.map(() => []);
      slotParas.forEach((p, j) => buckets[Math.min(j, buckets.length - 1)].push(p));
      buckets.map((b, j) => (j ? fromText(b) : b)).forEach((b, j) => { if (b.length) out.set(bodySlots[j].phIdx, { idx: bodySlots[j].phIdx, paragraphs: b }); });
    }
    // #638: the KPI value box shows a number, not a list item — its `- **4.2 億円**` line arrives as a bullet,
    // which would inherit the master's lvl1 glyph ("•4.2 億円"). Unbulleted → export writes <a:buNone/>.
    // Idempotent with #645: a value box whose role is body already got slotParas (unbulleted) above.
    const kpiValuePh = kpiValueSlot(shape, col, layout)?.phIdx;
    const kpiValue = kpiValuePh ? out.get(kpiValuePh) : undefined;
    if (kpiValue) out.set(kpiValue.idx, { ...kpiValue, paragraphs: kpiValue.paragraphs.map(unbullet) });
    if (kpiValue && isTightLine(kpiValue.paragraphs, phByIdx.get(kpiValue.idx)!.style)) overlay.oneLine.add(kpiValue.idx);

    // chrome number → EDITABLE slide content (decision ③), preserving the baked format's number
    // ("1"→"i+1", "STEP 1"→"STEP i+1"). Empty groups get no chrome → clean.
    if (chromeSlot) {
      const baked = bakedText(phByIdx.get(chromeSlot.phIdx)?.shapeXml ?? "");
      const num = String(i + 1);
      const text = /\d/.test(baked) ? baked.replace(/\d+/, num) : num;
      out.set(chromeSlot.phIdx, { idx: chromeSlot.phIdx, paragraphs: [{ segments: [{ text }] }] });
    }
    // picture slots: no entry → inherited (a Markdown deck can't fill an image).
  }
  return { content: out, overlay };
}

/**
 * ADR-0030 (BindingPlan) — the single OBSERVED binding plan for one slide on its resolved layout, using
 * the EXACT dispatch the export + preview use (placeholder-filler:145 / SlidePreview:199): a grouped slide
 * on a group layout fills via expandGroups, everything else via bindContentByRole. Lifting that same branch
 * into a BindingPlan lets the diagnostic layer warn on `unbound` instead of dropping silently — and because
 * it reuses the very functions export runs, the warn matches what would actually vanish.
 *
 * Non-group layout → delegate to resolveBinding (pure composition of the primitives). Group layout → MIRROR
 * expandGroups' result into the envelope (integration deferred to stage E): `assignments` come verbatim from
 * expandGroups, and `unbound` = the group content the column cap dropped (decision ②: groups beyond the
 * layout's column count) PLUS any meta content expandGroups left unplaced. Group cells are transformed
 * copies, so identity can't judge them — the column cap does; meta content stays by-reference, so identity
 * judges it. Pure (R2).
 */
export function slideBindingPlan(slide: SlideIR, layout: LayoutInfo): BindingPlan {
  const grouped = isGroupedSlide(slide) && !!detectGroups(layout); // statement/quote: not a group (#593)
  const plan = grouped ? groupBindingPlan(slide, layout) : resolveBinding(slide, layout.placeholders);
  // #597: the fixed fallback for slot-less rows — planned on the SAME render map export/preview draw (R8).
  const { rescues } = planFieldRescue(slide, layout, grouped ? expandGroups(slide, layout) : bindContentByRole(slide, layout.placeholders));
  return rescues.length > 0 ? { ...plan, rescued: rescues } : plan;
}

function groupBindingPlan(slide: SlideIR, layout: LayoutInfo): BindingPlan {
  const shape = detectGroups(layout)!;

  const bound = expandGroups(slide, layout);
  const hasCtrTitle = layout.placeholders.some((p) => p.type.toLowerCase().includes("ctrtitle"));
  const isGroupIdx = (i: string) => /^[1-9]$/.test(i);
  const kept = new Set(columnOrdinals(slide).slice(0, shape.groups.length).map(String));
  const dropped = new Set(slide.placeholders.filter((c) => isGroupIdx(c.idx) && !kept.has(c.idx))); // decision ②: extra groups have no column → dropped
  const placed = new Set(bound.values()); // meta content is bound by reference (originals)

  const phRoleByIdx = new Map(layout.placeholders.map((p) => [p.idx, placeholderRole(p)] as const));
  const contentRef = (c: PlaceholderContent): ContentRef => ({ idx: c.idx, role: slideIdxRole(c.idx, hasCtrTitle), content: c });
  const phRef = (idx: string): PlaceholderRef => ({ idx, role: phRoleByIdx.get(idx) ?? "other" });

  const assignments = [...bound.entries()].map(([phIdx, content]) => ({ content: contentRef(content), placeholder: phRef(phIdx) }));
  // A content item is unbound iff non-blank AND (a group content that overflowed its columns, OR a meta
  // content expandGroups did not place). Group cells can't be judged by identity (they are copies).
  const unbound = slide.placeholders
    .filter((c) => !isBlankParagraphs(c.paragraphs) && (isGroupIdx(c.idx) ? dropped.has(c) : !placed.has(c)))
    .map(contentRef);
  const filled = new Set(bound.keys());
  const unfilled = layout.placeholders.filter((p) => !filled.has(p.idx) && placeholderRole(p) !== "slideNumber").map((p) => phRef(p.idx));
  return { assignments, unbound, unfilled };
}
