/**
 * text-above.ts — #1325: a figure keeps how many paragraphs of its text were written above it (`textAbove`); the rest was
 * written below. The reader counts here, the writers put the pieces back in order here, and an edit of the text keeps the
 * figure between the same two paragraphs here (R8). Pure (R2).
 */
import type { FigureBlock, Paragraph, PlaceholderContent, SlideIR } from "./slide-schema";
import { figureFields, slideFigures } from "./slide-figures";

const blank = (p: Paragraph) => p.segments.every((s) => s.text.trim() === "");

/** The text a figure shares its column with: that of its own number, else (a figure beside the one body) the first. */
export function textOfFigure(slide: SlideIR, f: FigureBlock): PlaceholderContent | undefined {
  const at = (idx: string) => slide.placeholders.find((p) => p.idx === idx);
  return at(f.placeholderIdx) ?? at("1");
}

/** How many paragraphs, counted from the end of its text, were written below `f`; 0 = none. */
export function textBelow(slide: SlideIR, f: FigureBlock): number {
  const paragraphs = f.textAbove === undefined ? [] : textOfFigure(slide, f)?.paragraphs ?? [];
  const below = paragraphs.slice(f.textAbove ?? 0);
  return below.every(blank) ? 0 : below.length;
}

/** `lines` with a cut before line `cuts[i]` for each figure → the same without the blank lines around those cuts, which
 *  only set the figure apart, and how many lines stand above each figure (undefined = nothing is written below it). */
export function cutLines(lines: readonly string[], cuts: readonly number[]): { lines: string[]; above: (number | undefined)[] } {
  const isBlank = (i: number) => lines[i].trim() === "";
  const drop = new Set<number>();
  for (const cut of cuts) {
    for (let i = cut - 1; i >= 0 && isBlank(i); i--) drop.add(i);
    for (let i = cut; i < lines.length && isBlank(i); i++) drop.add(i);
  }
  for (let i = 0; i < lines.length && (isBlank(i) || drop.has(i)); i++) drop.add(i);
  for (let i = lines.length - 1; i >= 0 && (isBlank(i) || drop.has(i)); i--) drop.add(i);
  const kept = lines.flatMap((_, i) => (drop.has(i) ? [] : [i]));
  return {
    lines: kept.map((i) => lines[i]),
    above: cuts.map((cut) => { const n = kept.filter((i) => i < cut).length; return n < kept.length ? n : undefined; }),
  };
}

/** A text and its figures in the order they were written: each piece as Markdown, `write` for the paragraphs. */
export function inWrittenOrder(paragraphs: readonly Paragraph[], figs: readonly FigureBlock[], write: (ps: Paragraph[]) => string, figure: (f: FigureBlock) => string): string[] {
  const out: string[] = [];
  let done = 0;
  for (const f of figs) {
    const upTo = Math.max(done, Math.min(f.textAbove ?? paragraphs.length, paragraphs.length));
    if (upTo > done) out.push(write(paragraphs.slice(done, upTo)));
    done = upTo;
    out.push(figure(f));
  }
  if (done < paragraphs.length) out.push(write(paragraphs.slice(done)));
  return out;
}

/** `after` = `before` with its texts edited: each figure stays between the same two paragraphs. What is written at the
 *  place of the figure itself goes above it, unless the text ends with it. Returns `after` itself when nothing moves. */
export function keepTextAbove(before: SlideIR, after: SlideIR): SlideIR {
  if (before.placeholders === after.placeholders) return after;
  const figs = slideFigures(after);
  const moved = figs.map((f): FigureBlock => {
    const was = f.textAbove === undefined ? undefined : textOfFigure(before, f)?.paragraphs;
    const now = textOfFigure(after, f)?.paragraphs ?? [];
    if (!was || was === now || was.length === 0) return f;
    const same = (a: Paragraph, b: Paragraph) => JSON.stringify(a) === JSON.stringify(b);
    const most = Math.min(was.length, now.length);
    let head = 0;
    while (head < most && same(was[head], now[head])) head++;
    let tail = 0;
    while (tail < most - head && same(was[was.length - 1 - tail], now[now.length - 1 - tail])) tail++;
    const at = f.textAbove!;
    const above = at <= head ? at : at >= was.length - tail ? now.length - (was.length - at) : Math.min(at, now.length - tail);
    if (above === at && above < now.length) return f;
    const next: FigureBlock = { ...f, textAbove: above };
    if (above >= now.length) delete next.textAbove;
    return next;
  });
  return moved.every((f, i) => f === figs[i]) ? after : { ...after, ...figureFields(moved) };
}
