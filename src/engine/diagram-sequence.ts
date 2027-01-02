/**
 * diagram-sequence.ts — Sequence-diagram layout + painter (a SECOND diagram engine).
 *
 * Unlike the node-edge/layered engine, a sequence diagram is temporal: participants
 * are vertical lifelines across the top, and messages are horizontal arrows ordered
 * top→bottom (by edge order). Rendered via the shared DrawTarget → native PPTX shapes
 * + preview SVG (WYSIWYG), NOT a Mermaid image. M1: participants, lifelines, sync/
 * return messages (+ self-loop). M2: alt/loop/opt/par fragments. M3: alt `else`
 * branch dividers, activation bars, async (open) arrowheads. M4 (#270): notes
 * (Note over/left of/right of) — also carries sequenceSpecToMermaid (the reverse
 * DiagramSpec→Mermaid direction), matching the parse+serialize+layout+paint grouping
 * used by the other diagram-<type>.ts modules (gantt/journey/xychart).
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import type { DiagramSpec } from "./schema";
import { figureColorsOf, type ThemeConfig } from "./theme";
import { estTextWidth, type DrawTarget } from "./draw-target";
import { pageLabelInk } from "./diagram-label-ink";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { BASE_PT, bestTextSize, NAME_MORE, noteBox, selfLabelW } from "./sequence-text";

export interface SeqLayout {
  /** The size (pt) of messages and notes, before the fit (#1320). */
  pt: number;
  parts: { id: string; label: string; cx: number; boxX: number; boxW: number }[];
  boxY: number;
  boxH: number;
  lifelineBottom: number;
  msgs: { fromX: number; toX: number; y: number; label?: string; dash: boolean; self: boolean; async: boolean;
    /** Self-messages: the width of the label's box. */
    labelW: number }[];
  frags: { x: number; y: number; w: number; h: number; kind: string; label: string; dividers: { y: number; label: string }[] }[];
  acts: { id: string; x: number; y: number; w: number; h: number }[];
  notes: { x: number; y: number; w: number; h: number; lines: string[] }[];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

/** The fit target (region w×h, inches) a region-embedded sequence layout compacts itself toward
 *  (#388). Omitted → the historical full-slide layout (solo slides stay byte-identical). */
export interface SeqFit {
  w: number;
  h: number;
  /** The size (pt) of the slide's own text around the figure: the names grow no larger (#1320). */
  textPt?: number;
  /** Text at this size instead of the best one: a figure keeps its size while it is dragged. */
  pt?: number;
}

/** From a message's line to the middle of its label: below the line for a self-message, above it for any other. */
const SELF_LABEL_MID = 0.15;
const MSG_LABEL_MID = 0.155;
/** How far a self-message reaches out of its lifeline, and where its label starts. */
const SELF_LINE_W = 0.45;
const SELF_LABEL_X = SELF_LINE_W + 0.08;
/** The height of a line of label text, as a multiple of its size. */
const LABEL_EM = 1.2;
/** Between the labels of a self-message and the next message: seen as two texts, not as two lines of one (#1359). */
const LABELS_APART = 0.12;

/** Columns never get narrower than their texts need, up to MAX (inches): a narrower column would push the message
 *  labels into the per-label shrink path (#228) and trade one tiny-font failure for another. For text at BASE_PT. */
const MIN_COL_W = { min: 1.0, max: 1.8 };
const minColW = (spec: DiagramSpec, pt: number): number => {
  const need = [...spec.edges.map((e) => estTextWidth(e.label ?? "", pt) / 72 + 0.3), ...spec.nodes.map((n) => (estTextWidth(n.label, pt + NAME_MORE) / 72 + 0.1) / 0.78)];
  return Math.min((MIN_COL_W.max * pt) / BASE_PT, Math.max(MIN_COL_W.min, ...need));
};

export function computeSequenceLayout(spec: DiagramSpec, contentTop: number, fit?: SeqFit): SeqLayout {
  const at = (pt: number) => layoutAt(spec, contentTop, pt, fit);
  return fit ? bestTextSize(spec, fit, at) : at(BASE_PT);
}

function layoutAt(spec: DiagramSpec, contentTop: number, pt: number, fit?: SeqFit): SeqLayout {
  const parts = spec.nodes;
  const n = Math.max(parts.length, 1);
  // #388: everything drawn here is later scaled UNIFORMLY into the region (fonts included, no
  // floor), so whitespace in the natural layout directly costs font size. With a fit target the
  // layout tightens its vertical constants and narrows the column spread toward the region's
  // aspect ratio; without one, the historical constants apply unchanged.
  const margin = fit ? 0.1 : 0.6;
  const boxH = fit ? 0.42 : 0.5;
  const gap = fit ? 0.32 : 0.5;
  const headGap = fit ? 0.36 : 0.45; // participant box → first message row
  const noteH = 0.4;
  const noteStack = 0.12; // gap between stacked notes (or a note and whatever follows in the same slot)
  // A message's label is drawn 0.28in ABOVE its line (see the msgs loop below) — a
  // note ending right where that message starts would collide with the label, so a
  // note→message transition needs extra headroom a note→note one doesn't.
  const noteToMsgClearance = 0.3;
  // A self-message's label stands BELOW its line, the next one's label above its own: between the two lines there is
  // room for both texts where the next message passes on that side (#1321). A full slide has it already.
  const order = new Map(parts.map((p, i) => [p.id, i]));
  const selfToMsg = SELF_LABEL_MID + MSG_LABEL_MID + (pt * LABEL_EM) / 72 + (fit ? LABELS_APART : 0.03);
  const rowAfter = spec.edges.map((e, k) => {
    const next = spec.edges[k + 1];
    const meets = next && e.from === e.to && e.label && next.label && next.from !== next.to
      && Math.max(order.get(next.from) ?? 0, order.get(next.to) ?? 0) > (order.get(e.from) ?? 0);
    return meets ? Math.max(gap, selfToMsg) : gap;
  });
  const noteW = (1.8 * pt) / BASE_PT;
  const notePad = 0.15;

  // Notes in walk order (slot by slot), so that each pairs with its y from the walk, and their boxes in columns of
  // width `col`. A note over participants may be as wide as the figure; one beside them goes on in more lines (#1320).
  const notesInWalkOrder: DiagramSpec["notes"] = [];
  for (let k = 0; k <= spec.edges.length; k++) notesInWalkOrder.push(...spec.notes.filter((x) => x.at === k));
  const indexOf = new Map(parts.map((p, i) => [p.id, i]));
  const spanOf = (nt: DiagramSpec["notes"][number]): [number, number] => {
    const at = nt.participants.map((id) => indexOf.get(id)).filter((v): v is number => v !== undefined);
    return at.length ? [Math.min(...at), Math.max(...at)] : [0, 0];
  };
  const noteBoxes = (col: number) => notesInWalkOrder.map((nt) => {
    const [lo, hi] = spanOf(nt);
    return nt.placement === "over"
      ? noteBox(nt.text, pt, Math.max((hi - lo) * col + noteW * 0.6, noteW * 0.7), n * col, noteH)
      : noteBox(nt.text, pt, noteW, noteW, noteH);
  });

  // The slot walk (notes then message per slot) computed once as pure y-advances, so the fit
  // branch can measure the content height without duplicating the walk (R8). `start` is the y of
  // the first message row; the no-fit call sites see the exact historical arithmetic.
  function walkYs(start: number, heights: number[]): { noteYs: number[]; msgYs: number[]; lifelineBottom: number } {
    const noteYs: number[] = [];
    const msgYs: number[] = [];
    let cursorY = start;
    for (let k = 0; k <= spec.edges.length; k++) {
      const notesHere = spec.notes.filter((x) => x.at === k);
      for (let j = 0; j < notesHere.length; j++) {
        cursorY += heights[noteYs.push(cursorY) - 1] + noteStack;
      }
      if (k < spec.edges.length) {
        if (notesHere.length) cursorY += noteToMsgClearance;
        msgYs.push(cursorY);
        cursorY += rowAfter[k];
      }
    }
    return { noteYs, msgYs, lifelineBottom: cursorY + (fit ? 0.1 : 0.3) };
  }

  let colW = (SLIDE_W - 2 * margin) / n;
  if (fit && fit.h > 0.05) {
    // The uniform fit scale is min(availW/bw, availH/bh); it is maximised when the layout's
    // aspect matches the region's. bh is fixed by the message/note count (probe walk below), so
    // pick the column width that brings bw down to bh × regionAspect — clamped to minColW so
    // long labels keep room, and never wider than the full-slide spread.
    const full = colW;
    const narrowed = (heights: number[]) => {
      const bh = boxH + headGap + walkYs(0, heights).lifelineBottom + 0.2; // + the ±0.1 bbox pads
      const desiredW = bh * (fit.w / fit.h);
      return Math.min(full, Math.max((desiredW - 2 * margin) / n, minColW(spec, pt)));
    };
    colW = narrowed(notesInWalkOrder.map(() => noteH));
    colW = narrowed(noteBoxes(colW).map((b) => b.h)); // notes of several lines make the figure taller
  }
  const boxes = noteBoxes(colW);
  const boxW = Math.min(colW * 0.78, 2.2);
  // Centre the block vertically in the available space so it clears the slide's
  // title/subtitle (top-aligning at contentTop overlapped them). Conservatively
  // assumes every note precedes a message (worst case) — at most under-centres.
  const naturalH =
    boxH + headGap + rowAfter.reduce((h, row) => h + row, 0) + boxes.reduce((h, b) => h + b.h + noteStack + noteToMsgClearance, 0) + 0.3;
  const avail = SLIDE_H - contentTop - 0.4;
  const boxY = naturalH < avail ? contentTop + (avail - naturalH) / 2 : contentTop;
  const cx = (i: number) => margin + colW * i + colW / 2;

  const partLayout = parts.map((p, i) => ({ id: p.id, label: p.label, cx: cx(i), boxX: cx(i) - boxW / 2, boxW }));
  const idx = new Map(parts.map((p, i) => [p.id, i]));
  const cxById = new Map(partLayout.map((p) => [p.id, p.cx]));

  // Walk message slots 0..edges.length; any note pinned "at" a slot claims its own
  // row just before that slot's message (or, for `at === edges.length`, after the
  // last message), so notes never collide with message arrows/labels.
  const firstMsgY = boxY + boxH + headGap;
  const walked = walkYs(firstMsgY, boxes.map((b) => b.h));
  const msgs: SeqLayout["msgs"] = spec.edges.map((e, k) => {
    const fi = idx.get(e.from) ?? 0;
    const ti = idx.get(e.to) ?? 0;
    return {
      fromX: cx(fi),
      toX: cx(ti),
      y: walked.msgYs[k],
      label: e.label,
      dash: e.style?.dash ?? false,
      self: e.from === e.to,
      async: e.style?.async ?? false,
      labelW: e.from === e.to ? selfLabelW(e.label ?? "", pt, margin + n * colW - cx(fi) - SELF_LABEL_X) : 0,
    };
  });
  const notes: SeqLayout["notes"] = notesInWalkOrder.map((nt, j) => {
    const [lo, hi] = spanOf(nt).map(cx);
    const { w, h, lines } = boxes[j];
    const left = margin, right = margin + n * colW;
    const centred = (lo + hi) / 2 - w / 2;
    const x = nt.placement === "left_of" ? lo - w - notePad
      : nt.placement !== "over" ? hi + notePad
      : w <= right - left ? Math.min(Math.max(centred, left), right - w) : centred;
    return { x, y: walked.noteYs[j], w, h, lines };
  });
  const lifelineBottom = walked.lifelineBottom;

  // combined-fragment boxes (alt/loop/opt/par) over their message range, plus
  // `else`/`and` branch divider lines at their message positions.
  const leftX = partLayout.length ? partLayout[0].cx : margin;
  const rightX = partLayout.length ? partLayout[partLayout.length - 1].cx : SLIDE_W - margin;
  const padX = 0.35;
  const frags = spec.fragments.map((f) => {
    const top = (msgs[f.from]?.y ?? firstMsgY) - 0.3;
    const bot = (msgs[f.to]?.y ?? firstMsgY) + 0.22;
    const dividers = (f.dividers ?? []).map((d) => ({
      y: (msgs[d.at]?.y ?? firstMsgY) - gap / 2,
      label: d.label,
    }));
    return { x: leftX - padX, y: top, w: rightX - leftX + 2 * padX, h: bot - top, kind: f.kind, label: f.label, dividers };
  });

  // activation bars: a thin rect on the participant's lifeline over its msg span.
  const actW = 0.16;
  const acts = spec.activations.map((a) => {
    const cv = cxById.get(a.participant) ?? margin;
    const top = msgs[a.from]?.y ?? firstMsgY;
    const bot = msgs[a.to]?.y ?? top;
    return { id: a.participant, x: cv - actW / 2, y: top, w: actW, h: Math.max(bot - top, 0.18) };
  });

  let minX = margin - 0.1;
  // The historical bbox right edge assumed the full-slide spread; a fit-compacted layout ends at
  // the last column's right edge instead (otherwise the compaction would never reach the fit
  // scale). The no-fit expression is kept verbatim for float-exactness.
  let maxX = fit ? margin + n * colW + 0.1 : SLIDE_W - margin + 0.1;
  for (const f of frags) { minX = Math.min(minX, f.x); maxX = Math.max(maxX, f.x + f.w); }
  for (const nt of notes) { minX = Math.min(minX, nt.x); maxX = Math.max(maxX, nt.x + nt.w); }
  // The label beside the last participant's message to itself reaches past the last column (#1321).
  if (fit) for (const m of msgs) if (m.self && m.label) maxX = Math.max(maxX, m.fromX + SELF_LABEL_X + m.labelW);
  return {
    pt,
    parts: partLayout,
    boxY,
    boxH,
    lifelineBottom,
    msgs,
    frags,
    acts,
    notes,
    bbox: { minX, minY: boxY - 0.1, maxX, maxY: lifelineBottom + 0.1 },
  };
}

export function paintSequence(dt: DrawTarget, lay: SeqLayout, theme: ThemeConfig): void {
  const ds = theme.diagram_style;
  const fonts = theme.fonts;
  const lineColor = ds.edge_color;
  const labelColor = pageLabelInk(theme); // the line grey is too light for text (#925)
  const fill = theme.palette.navy;
  const border = theme.palette.accent;
  const { box, surface } = figureColorsOf(theme);
  const textColor = box.ink;
  const w = ds.edge_width;

  // Each participant = its dashed lifeline + header box + label, as ONE sub-group
  // (so dragging a participant in PowerPoint moves the lifeline with it).
  for (const p of lay.parts) {
    dt.beginGroup();
    dt.line({ x: p.cx, y: lay.boxY + lay.boxH }, { x: p.cx, y: lay.lifelineBottom }, { color: lineColor, width: 1, dash: true, arrow: false });
    dt.shape("rect", { x: p.boxX, y: lay.boxY, w: p.boxW, h: lay.boxH }, { fill, line: { color: border, width: 1.25 } });
    dt.text(
      [{ text: p.label, fontSize: lay.pt + NAME_MORE, fontFace: fonts.heading, color: textColor, bold: true }],
      { x: p.boxX, y: lay.boxY, w: p.boxW, h: lay.boxH },
      { align: "center", valign: "middle", shrink: true },
    );
    // activation bars on this participant's lifeline (move with the participant)
    for (const a of lay.acts) {
      if (a.id !== p.id) continue;
      dt.shape("rect", { x: a.x, y: a.y, w: a.w, h: a.h }, { fill, line: { color: border, width: 0.75 } });
    }
    dt.endGroup();
  }
  // Each combined fragment (alt/loop/opt/par) = outline box + labelled corner tab,
  // grouped together.
  for (const fr of lay.frags) {
    dt.beginGroup();
    dt.shape("rect", { x: fr.x, y: fr.y, w: fr.w, h: fr.h }, { fill: null, line: { color: border, width: 1 } });
    const tabW = 0.9;
    const tabH = 0.26;
    dt.shape("rect", { x: fr.x, y: fr.y, w: tabW, h: tabH }, { fill, line: { color: border, width: 1 } });
    dt.text([{ text: fr.kind, fontSize: lay.pt, fontFace: fonts.heading, color: textColor, bold: true }],
      { x: fr.x + 0.05, y: fr.y, w: tabW - 0.1, h: tabH }, { align: "left", valign: "middle", shrink: true });
    if (fr.label) {
      dt.text([{ text: fr.label, fontSize: lay.pt, fontFace: fonts.body, color: labelColor, bold: false }],
        { x: fr.x + tabW + 0.1, y: fr.y, w: fr.w - tabW - 0.2, h: tabH }, { align: "left", valign: "middle", shrink: true });
    }
    // alt `else` / par `and` branch dividers: a dashed line across + branch label
    for (const d of fr.dividers) {
      dt.line({ x: fr.x, y: d.y }, { x: fr.x + fr.w, y: d.y }, { color: border, width: 0.75, dash: true, arrow: false });
      if (d.label) {
        dt.text([{ text: d.label, fontSize: lay.pt, fontFace: fonts.body, color: labelColor, bold: false }],
          { x: fr.x + 0.12, y: d.y, w: fr.w - 0.24, h: 0.22 }, { align: "left", valign: "middle", shrink: true });
      }
    }
    dt.endGroup();
  }

  // Each note (Note over/left of/right of) = a filled box + centred text, its own group.
  const noteFill = theme.figure ? surface.fill : theme.palette.amber;
  const noteBorder = theme.figure ? border : theme.palette.accent_dark;
  const noteTextColor = theme.figure ? surface.ink : theme.palette.dark_text;
  for (const nt of lay.notes) {
    dt.beginGroup();
    dt.shape("rect", { x: nt.x, y: nt.y, w: nt.w, h: nt.h }, { fill: noteFill, line: { color: noteBorder, width: 1 } });
    dt.text(nt.lines.map((text) => ({ text, fontSize: lay.pt, fontFace: fonts.body, color: noteTextColor, bold: false })),
      { x: nt.x + 0.08, y: nt.y, w: nt.w - 0.16, h: nt.h }, { align: "center", valign: "middle", shrink: true, ...(nt.lines.length > 1 ? { softLines: true } : {}) });
    dt.endGroup();
  }

  // Each message (ordered top→bottom) = its arrow line(s) + label, as ONE sub-group.
  for (const m of lay.msgs) {
    dt.beginGroup();
    if (m.self) {
      const lw = SELF_LINE_W;
      const lh = 0.28;
      dt.line({ x: m.fromX, y: m.y }, { x: m.fromX + lw, y: m.y }, { color: lineColor, width: w, dash: m.dash, arrow: false });
      dt.line({ x: m.fromX + lw, y: m.y }, { x: m.fromX + lw, y: m.y + lh }, { color: lineColor, width: w, dash: m.dash, arrow: false });
      dt.line({ x: m.fromX + lw, y: m.y + lh }, { x: m.fromX, y: m.y + lh }, { color: lineColor, width: w, dash: m.dash, arrow: true, openArrow: m.async });
      if (m.label) {
        dt.text([{ text: m.label, fontSize: lay.pt, fontFace: fonts.body, color: labelColor, bold: false }],
          { x: m.fromX + SELF_LABEL_X, y: m.y, w: m.labelW, h: 0.3 }, { align: "left", valign: "middle", shrink: true, softLines: true });
      }
    } else {
      dt.line({ x: m.fromX, y: m.y }, { x: m.toX, y: m.y }, { color: lineColor, width: w, dash: m.dash, arrow: true, openArrow: m.async });
      if (m.label) {
        const x1 = Math.min(m.fromX, m.toX);
        dt.text([{ text: m.label, fontSize: lay.pt, fontFace: fonts.body, color: labelColor, bold: false }],
          { x: x1, y: m.y - 0.28, w: Math.abs(m.toX - m.fromX), h: 0.25 }, { align: "center", valign: "middle", shrink: true });
      }
    }
    dt.endGroup();
  }
}

// ── DiagramSpec (sequence) → Mermaid (reverse direction; R8 agreement with the
// parser in mermaid-uml-parser.ts's parseMermaidSequence) ──

/** Mermaid message operator for a message's dash (return) + async flags. */
function seqArrow(dash: boolean | undefined, async: boolean | undefined): string {
  if (async) return dash ? "--)" : "-)";
  return dash ? "-->>" : "->>";
}

/** A note's placement + participants → Mermaid `Note <kw> <ids>: text`. */
function noteToMermaid(nt: DiagramSpec["notes"][number]): string {
  const kw = nt.placement === "over" ? "over" : nt.placement === "left_of" ? "left of" : "right of";
  return `Note ${kw} ${nt.participants.join(",")}: ${nt.text}`;
}

export function sequenceSpecToMermaid(spec: DiagramSpec): string {
  let s = "sequenceDiagram\n";
  for (const n of spec.nodes) {
    s += n.label && n.label !== n.id ? `  participant ${n.id} as ${n.label}\n` : `  participant ${n.id}\n`;
  }
  // Walk messages in order, interleaving fragment open/divider/close and
  // activate/deactivate so the parser reconstructs the same indices.
  let depth = 1;
  const pad = () => "  ".repeat(depth);
  for (let i = 0; i < spec.edges.length; i++) {
    // opens at i (outermost = widest span first)
    for (const f of spec.fragments.filter((f) => f.from === i).sort((a, b) => (b.to - b.from) - (a.to - a.from))) {
      s += `${pad()}${f.kind}${f.label ? " " + f.label : ""}\n`;
      depth++;
    }
    // branch dividers at i (`else` for alt/opt/loop, `and` for par)
    for (const f of spec.fragments) {
      for (const d of f.dividers ?? []) {
        if (d.at === i) {
          const kw = f.kind === "par" ? "and" : "else";
          s += `${"  ".repeat(Math.max(1, depth - 1))}${kw}${d.label ? " " + d.label : ""}\n`;
        }
      }
    }
    for (const a of spec.activations) if (a.from === i) s += `${pad()}activate ${a.participant}\n`;
    for (const nt of spec.notes ?? []) if (nt.at === i) s += `${pad()}${noteToMermaid(nt)}\n`;
    const e = spec.edges[i];
    s += `${pad()}${e.from}${seqArrow(e.style?.dash, e.style?.async)}${e.to}: ${e.label ?? ""}\n`;
    for (const a of spec.activations) if (a.to === i) s += `${pad()}deactivate ${a.participant}\n`;
    // closes at i — every fragment ending here emits an `end` (all identical, so
    // only the count matters); each one closes a nesting level.
    const closes = spec.fragments.filter((f) => f.to === i).length;
    for (let c = 0; c < closes; c++) {
      depth = Math.max(1, depth - 1);
      s += `${pad()}end\n`;
    }
  }
  // notes pinned after the last message (or, with zero messages, at position 0)
  for (const nt of spec.notes ?? []) if (nt.at >= spec.edges.length) s += `${pad()}${noteToMermaid(nt)}\n`;
  return s;
}
