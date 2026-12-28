/**
 * diagram-timeline.ts — Timeline layout + painter (a temporal "second engine",
 * like diagram-sequence). A `timeline` is a horizontal axis of PERIODS, each with
 * a marker dot, a period label, and a stack of event cards; consecutive periods
 * can be grouped into labelled SECTIONS. Rendered via the shared DrawTarget →
 * native PPTX shapes + preview SVG (WYSIWYG), not a Mermaid image.
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import type { DiagramSpec, Node } from "./schema";
import { type ThemeConfig, bareTextColor, figureColorsOf } from "./theme";
import { chartLayoutSize, estTextWidth, FIT_PAD, wrapToWidth, type DrawTarget } from "./draw-target";
import { TEXT_LINE_EM, TEXT_SCALE, textRoom } from "./figure-text";
import { readableLines } from "./figure-label-break";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { datedNames, timeScale } from "./timeline-dates";

type Box = { x: number; y: number; w: number; h: number };

export interface TimelineLayout {
  axisY: number;
  axisX1: number;
  axisX2: number;
  periods: { cx: number; label: string; lines: string[]; labelBox: Box; events: { box: Box; text: string; lines?: string[] }[] }[];
  sections: { x: number; w: number; y: number; h: number; label: string }[];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

/** The cards under a period, top to bottom: its `sublabel` (a one-line description, #1114), then its events. */
export const periodCards = (p: Pick<Node, "sublabel" | "attributes">): string[] => [...(p.sublabel?.trim() ? [p.sublabel] : []), ...(p.attributes ?? [])];

const EVENT_PT = 11;
const LABEL_PT = 12;
const TEXT_SPARE = 1.15; // typefaces set a text wider than estimated
const CARD_PAD = 0.08; // each side of a card's text
/** Narrowest column of a period in a region (inches). */
const MIN_COL_W = 0.8;
/** On a time scale the card of the closest two periods has at most this many lines; more → equal distances. */
const MAX_CARD_LINES = 3;

/** A timeline with room to spare is drawn with its period names at 18pt, the largest text of a figure (figure-text). */
const LARGE = 18 / LABEL_PT;
const LARGE_LINES = 2;
/** On a time scale a section starts this far before the middle of its first period's dot, and ends this far before the
 *  next one (inches): a band that starts earlier would say an earlier date. */
const SECTION_LEAD = 0.1;
const SECTION_GAP = 0.06;
const SECTION_PT = 11;
const SECTION_PAD = 0.1; // each side of a section's name
/** How much of the height left over goes to the axis, the names and each card, and at most how much of their own size. */
const SPREAD = { axis: 0.15, name: 0.1, cards: 0.45, maxAxis: 0.3, maxName: 0.12, maxCard: 0.8 };

/** @param region the region the timeline will be fitted into (inches): laid out for that size, with as many lines per
 *    card as its text needs there (figure-text). Omitted → the full-slide layout. */
export function computeTimelineLayout(spec: DiagramSpec, contentTop: number, region?: { w: number; h: number }): TimelineLayout {
  const larger = region && layoutAt(spec, contentTop, region, LARGE);
  return (larger?.fits ? larger : layoutAt(spec, contentTop, region, TEXT_SCALE)).layout;
}

/** `fits`: at this text scale nothing had to give way: the full width, no card of more than LARGE_LINES lines. */
function layoutAt(spec: DiagramSpec, contentTop: number, region: { w: number; h: number } | undefined, textScale: number): { layout: TimelineLayout; fits: boolean } {
  const periods = spec.nodes;
  const equal = 1 / Math.max(periods.length, 1); // one period's share of the width
  const margin = region ? 0.1 : 0.7;
  const nameOf = new Map(spec.groups.map((g) => [g.id, g.label])); // `group` may also be the name itself
  const sectionName = (group: string) => nameOf.get(group) || group;

  const hasSections = periods.some((p) => p.group);
  const sectionBandH = hasSections ? 0.42 : 0;
  // a region is often low: no more air around the axis than its dots need
  const { axisGap: axisGap0, lineH, labelGap: labelGap0, cardGap } = region
    ? { axisGap: hasSections ? 0.2 : 0.1, lineH: 0.28, labelGap: 0.05, cardGap: 0.07 }
    : { axisGap: 0.45, lineH: 0.36, labelGap: 0.12, cardGap: 0.1 };
  const room = region && textRoom(region, textScale);
  const cardWOf = (col: number) => Math.min(col * (region ? 0.92 : 0.86), 2.4);
  const cardLines = (text: string, col: number): { lines: string[]; decided: boolean } => {
    const w = (cardWOf(col) - 2 * CARD_PAD) * 72 - 2;
    const lines = readableLines(text, (l) => estTextWidth(l, EVENT_PT) * TEXT_SPARE <= w);
    return lines ? { lines, decided: true } : { lines: wrapToWidth(text, w, EVENT_PT), decided: false };
  };
  const linesIn = (text: string, col: number) => cardLines(text, col).lines.length;

  // Dates in the names: the periods stand where the dates say, as long as the closest two leave room for their texts.
  const labels = periods.map((p) => p.label);
  const names = datedNames(labels);
  const widthIn = (lines: readonly string[]) => Math.max(0, ...lines.map((l) => (estTextWidth(l, LABEL_PT) / 72) * TEXT_SPARE)) + 0.1;
  const fullW = region ? region.w - 2 * FIT_PAD - 0.2 : SLIDE_W - 2 * margin;
  const roomW = room ? room.w - 0.2 : fullW;
  const scale = timeScale(labels);
  const timedShare = scale ? scale.step / (1 + scale.step) : 0; // the first and the last period need half a column outside
  // On a time scale a section runs from its first period to the next section's: one that is the last period needs its name there.
  const n = periods.length;
  const lastAlone = n > 0 && !!periods[n - 1].group && periods[n - 1].group !== periods[n - 2]?.group ? estTextWidth(sectionName(periods[n - 1].group!), SECTION_PT) / 72 + 2 * SECTION_PAD : 0;
  const nameW = Math.max(MIN_COL_W, widthIn(names?.flat() ?? []), 2 * (lastAlone - SECTION_LEAD + 0.05));
  const timed = scale && nameW <= fullW * timedShare
    && periods.flatMap(periodCards).every((t) => linesIn(t, Math.max(nameW, roomW * timedShare)) <= MAX_CARD_LINES) ? scale : undefined;
  const share = timed ? timedShare : equal;
  const minCol = timed ? nameW : MIN_COL_W;
  const inTwo = names && widthIn(labels) > Math.max(minCol, roomW * share); // the date above what happened then
  const labelH = inTwo ? lineH * 1.6 : lineH;
  const headH = sectionBandH + axisGap0 + 0.14 + labelH + labelGap0; // band + axis gap + period-label band
  const maxEvents = Math.max(1, ...periods.map((p) => periodCards(p).length));
  const linesH = (col: number) => {
    const lines = Math.max(1, ...periods.flatMap(periodCards).map((t) => linesIn(t, col)));
    return Math.max(0.3, (lines * EVENT_PT * TEXT_LINE_EM) / 72 + 0.06);
  };
  const blockH = (card: number) => headH + maxEvents * (card + cardGap);
  const colsW = (w: number) => (w - 0.2) * share; // the bounds below reach 0.1 past the columns on each side
  const size = room && chartLayoutSize(room, { w: minCol / share + 0.2, h: blockH(linesH(Math.max(minCol, colsW(room.w)))) + 0.2 }, layoutAt(spec, contentTop, undefined, textScale).layout.bbox);
  const colW = size ? colsW(size.w) : (SLIDE_W - 2 * margin) * share;
  const width = colW / share;
  const cx = (i: number) => margin + colW / 2 + (timed ? timed.at[i] * (width - colW) : colW * i);
  const slack = size ? Math.max(0, size.h - 0.2 - blockH(linesH(colW))) : 0;
  const axisGap = axisGap0 + Math.min(slack * SPREAD.axis, SPREAD.maxAxis);
  const labelGap = labelGap0 + Math.min(slack * SPREAD.name, SPREAD.maxName);
  const cardH = size ? linesH(colW) + Math.min((slack * SPREAD.cards) / maxEvents, linesH(colW) * SPREAD.maxCard) : Math.max(0.3, Math.min(0.6, (SLIDE_H - contentTop - headH - 0.4 - (maxEvents - 1) * cardGap) / maxEvents));
  const cardW = cardWOf(colW);

  // Centre the whole block vertically in the available space so it clears the
  // slide's title/subtitle (top-aligning at contentTop overlapped them).
  const naturalH = blockH(cardH) + axisGap - axisGap0 + labelGap - labelGap0;
  const avail = SLIDE_H - contentTop - 0.4;
  const top = naturalH < avail ? contentTop + (avail - naturalH) / 2 : contentTop;
  const axisY = top + sectionBandH + axisGap;
  const labelY = axisY + 0.14;
  const eventsTop = labelY + labelH + labelGap;

  const linesOf = (text: string) => {
    const { lines, decided } = cardLines(text, colW);
    return decided && lines.length > 1 ? { lines } : {};
  };
  const periodsL = periods.map((p, i) => {
    const c = cx(i);
    const events = periodCards(p).map((text, k) => ({
      box: { x: c - cardW / 2, y: eventsTop + k * (cardH + cardGap), w: cardW, h: cardH },
      text,
      ...linesOf(text),
    }));
    return {
      cx: c,
      label: p.label,
      lines: inTwo ? names[i] : [p.label],
      labelBox: { x: c - colW / 2 + 0.05, y: labelY, w: colW - 0.1, h: labelH },
      events,
    };
  });

  // sections = consecutive runs of periods sharing the same group
  const sections: TimelineLayout["sections"] = [];
  if (hasSections) {
    let i = 0;
    while (i < periods.length) {
      const g = periods[i].group;
      let j = i;
      while (j < periods.length && periods[j].group === g) j++;
      if (g) {
        const x1 = timed ? cx(i) - SECTION_LEAD : (i > 0 ? (cx(i - 1) + cx(i)) / 2 : cx(i) - colW / 2) + 0.05;
        const x2 = timed && j < periods.length ? cx(j) - SECTION_LEAD - SECTION_GAP : (j < periods.length ? (cx(j - 1) + cx(j)) / 2 : cx(j - 1) + colW / 2) - 0.05;
        sections.push({ x: x1, w: x2 - x1, y: top, h: sectionBandH - 0.08, label: sectionName(g) });
      }
      i = j;
    }
  }

  const lastY = eventsTop + maxEvents * (cardH + cardGap);
  const layout = {
    axisY,
    axisX1: cx(0),
    axisX2: cx(Math.max(periods.length, 1) - 1),
    periods: periodsL,
    sections,
    bbox: { minX: margin - 0.1, minY: top - 0.1, maxX: margin + width + 0.1, maxY: lastY + 0.1 },
  };
  const texts = periods.flatMap(periodCards).map((t) => cardLines(t, colW));
  return { layout, fits: !!size && !!room && size.w <= room.w + 1e-6 && size.h <= room.h + 1e-6 && texts.every((t) => t.decided && t.lines.length <= LARGE_LINES) };
}

export function paintTimeline(dt: DrawTarget, lay: TimelineLayout, theme: ThemeConfig): void {
  const fonts = theme.fonts;
  const accent = theme.palette.accent;
  const navy = theme.palette.navy;
  const { box } = figureColorsOf(theme); // text ON the event cards / section bands
  const ink = bareTextColor(theme); // bare period labels on the slide bg (contrast-derived)

  // section bands (drawn first, behind the axis)
  for (const s of lay.sections) {
    dt.beginGroup();
    dt.shape("rounded_rect", { x: s.x, y: s.y, w: s.w, h: s.h }, { fill: navy, line: { color: accent, width: 1 } });
    dt.text(
      [{ text: s.label, fontSize: SECTION_PT, fontFace: fonts.heading, color: box.accent, bold: true }],
      { x: s.x + SECTION_PAD, y: s.y, w: s.w - 2 * SECTION_PAD, h: s.h },
      { align: "center", valign: "middle", shrink: true },
    );
    dt.endGroup();
  }

  // the horizontal time axis
  dt.line({ x: lay.axisX1 - 0.2, y: lay.axisY }, { x: lay.axisX2 + 0.2, y: lay.axisY }, { color: accent, width: 2, arrow: false });

  // each period = its marker dot + period label + event cards (one sub-group)
  for (const p of lay.periods) {
    dt.beginGroup();
    const r = 0.08;
    dt.shape("circle", { x: p.cx - r, y: lay.axisY - r, w: 2 * r, h: 2 * r }, { fill: accent, line: { color: accent, width: 0 } });
    dt.text(
      p.lines.map((text) => ({ text, fontSize: LABEL_PT, fontFace: fonts.heading, color: ink, bold: true })),
      p.labelBox,
      { align: "center", valign: "middle", shrink: true, ...(p.lines.length > 1 ? { softLines: true } : {}) },
    );
    for (const e of p.events) {
      dt.shape("rounded_rect", e.box, { fill: navy, line: { color: accent, width: 1 } });
      dt.text(
        (e.lines ?? [e.text]).map((text) => ({ text, fontSize: EVENT_PT, fontFace: fonts.body, color: box.ink, bold: false })),
        { x: e.box.x + CARD_PAD, y: e.box.y, w: e.box.w - 2 * CARD_PAD, h: e.box.h },
        { align: "center", valign: "middle", shrink: true, ...(e.lines ? { softLines: true } : { wrap: true }) },
      );
    }
    dt.endGroup();
  }
}
