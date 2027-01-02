/**
 * sequence-text.ts — how large the text of a sequence figure is (#1320).
 *
 * The layout used to write its text at 9pt (names 11pt) whatever the box, and the fit then shrank everything together;
 * a note had a fixed width, so a longer text shrank once more. Here the text size is chosen for the box: the layout is
 * tried with larger text, and the one whose smallest text ends largest on the slide is taken.
 *
 * Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import { estTextWidth, fitTransform, shrinkScale } from "./draw-target";
import { NODE_TEXT_PT, TEXT_LINE_EM } from "./figure-text";
import { readableLines } from "./figure-label-break";
import type { SeqFit, SeqLayout } from "./diagram-sequence";

/** The size (pt, before the fit) of messages, notes and conditions; the names of the participants are NAME_MORE larger. */
export const BASE_PT = 9;
export const NAME_MORE = 2;
const SIZES = [9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13]; // the rows hold no more

/** What a self-message's label may take (inches, for text at BASE_PT) where the figure ends sooner. */
const SELF_LABEL_W = 1.8;
/** Its box is this much wider than the text is estimated: with other fonts the last letter would fall into the next line (#1359). */
const SELF_LABEL_SLACK = 1.08;

/** The width of a self-message's label box, which starts `room` inches before the figure's right edge. */
export const selfLabelW = (label: string, pt: number, room: number): number =>
  Math.min(Math.max(room, (SELF_LABEL_W * pt) / BASE_PT), (estTextWidth(label, pt) / 72) * SELF_LABEL_SLACK);
const NOTE_PAD = 0.16;

/** A note's box (inches) and lines: `least` wide, wider up to `most` while the text needs it, then in up to 3 lines. */
export function noteBox(text: string, pt: number, least: number, most: number, minH: number): { w: number; h: number; lines: string[] } {
  const need = (s: string) => estTextWidth(s, pt) / 72 + NOTE_PAD + 0.04;
  const room = Math.max(least, most);
  const lines = readableLines(text, (l) => need(l) <= room) ?? [text];
  const w = Math.min(room, Math.max(least, ...lines.map(need)));
  return { w, h: Math.max(minH, (lines.length * pt * TEXT_LINE_EM) / 72 + 0.1), lines };
}

/** The smallest text (pt, before the fit) a layout draws, labels that are shrunk into their place included. */
function smallest(lay: SeqLayout): number {
  const shrunk = (text: string, w: number) => lay.pt * shrinkScale([{ text, fs: lay.pt }], w * 72);
  return Math.min(lay.pt,
    ...lay.msgs.map((m) => shrunk(m.label ?? "", m.self ? m.labelW : Math.abs(m.toX - m.fromX))),
    ...lay.notes.flatMap((n) => n.lines.map((l) => shrunk(l, n.w - NOTE_PAD))));
}

/** The layout for a box of size `fit` whose text reads best there. Text grows only as far as the names stay within the
 *  size of the slide's own text, and never at the cost of the smallest one. */
export function bestTextSize(spec: DiagramSpec, fit: SeqFit, at: (pt: number) => SeqLayout): SeqLayout {
  if (fit.pt) return at(fit.pt);
  const base = at(BASE_PT);
  if (spec.fragments.length) return base; // a condition stands in the row of a message: larger texts would meet
  const seen = (lay: SeqLayout) => {
    const k = fitTransform(lay.bbox, { x: 0, y: 0, ...fit }).scale;
    return { lay, small: smallest(lay) * k, text: lay.pt * k, name: (lay.pt + NAME_MORE) * k };
  };
  const score = (s: { small: number; text: number }) => s.small + s.text / 2;
  const first = seen(base);
  return SIZES.map((pt) => seen(at(pt)))
    .filter((s) => s.name <= (fit.textPt ?? NODE_TEXT_PT) && s.small >= first.small - 1e-6)
    .reduce((a, b) => (score(b) > score(a) + 0.01 ? b : a), first).lay;
}
