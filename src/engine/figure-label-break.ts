/**
 * figure-label-break.ts — where the name in a box breaks into lines.
 *
 * Left to the drawing program, 「請求書を受け取る」 breaks wherever the line is full: 「請求書を受け取／る」 in PowerPoint,
 * elsewhere in the preview. The lines are therefore decided here, at the places a reader would pause: after a particle,
 * then where a new word starts. A number stays with its unit, and Latin and katakana words are not cut.
 *
 * Pure (R2).
 */
import { joinUnbreakable } from "./line-break-rules";

/** A longer run of katakana is a compound: better broken than set small. */
export const WORD = 10;

const PARTICLE = /[をはがにでとへもの、。・]/;
const HIRAGANA = /[ぁ-ゖ]/;
const KANJI = /[一-龠々]/;

/** How badly a break between two characters reads (0 = a natural pause). */
function badness(before: string, after: string): number {
  if (before === " " || after === " ") return 0;
  if (HIRAGANA.test(after)) return HIRAGANA.test(before) ? 3 : 4;
  if (PARTICLE.test(before)) return 0;
  if (HIRAGANA.test(before)) return 1;
  return KANJI.test(before) && KANJI.test(after) ? 2 : 1.5;
}

/** The places where `label` may break, and how badly. */
function places(label: string): { at: number; bad: number }[] {
  const held = new Set<number>(); // inside a word, or between a number and its unit
  for (const m of label.matchAll(/[\d.,]+ ?[十百千万億兆]*(?:[時日週年]間|[かヶカ]月|[^ -~])|[\x21-\x7e]+|[ァ-ヶー]+/g)) {
    if (/^[ァ-ヶー]/.test(m[0]) && m[0].length > WORD) continue;
    for (let i = 1; i < m[0].length; i++) held.add(m.index + i);
  }
  return [...label].reduce<{ at: number; bad: number }[]>((out, ch, i, all) => {
    const at = all.slice(0, i).join("").length;
    if (i > 1 && i < all.length - 1 && !held.has(at) && joinUnbreakable([all[i - 1], ch]).length === 2) out.push({ at, bad: badness(all[i - 1], ch) });
    return out;
  }, []);
}

/** `text` in as few lines as fit (up to 3), broken where it reads best; undefined when it needs more. */
export function readableLines(text: string, fits: (line: string) => boolean): string[] | undefined {
  return fits(text) ? [text] : breakLabel(text, 2, fits) ?? breakLabel(text, 3, fits);
}

/** `label` in exactly `n` lines (2 or 3) that all fit, broken where it reads best, the lines about equally long; undefined
 *  when there is no such way. */
export function breakLabel(label: string, n: number, fits: (line: string) => boolean): string[] | undefined {
  const at = places(label);
  let best: { lines: string[]; cost: number } | undefined;
  const consider = (lines: string[], bad: number): void => {
    const sizes = lines.map((l) => l.length);
    const cost = bad + 1 - Math.min(...sizes) / Math.max(...sizes);
    if (Math.min(...sizes) > 1 && (!best || cost < best.cost - 1e-9)) best = { lines, cost };
  };
  const line = (from: number, to?: number): string => label.slice(from, to).trim();
  for (const [i, a] of at.entries()) {
    if (!fits(line(0, a.at))) break;
    if (n === 2) {
      if (fits(line(a.at))) consider([line(0, a.at), line(a.at)], a.bad);
      continue;
    }
    for (const b of at.slice(i + 1)) {
      if (!fits(line(a.at, b.at))) break;
      if (fits(line(b.at))) consider([line(0, a.at), line(a.at, b.at), line(b.at)], a.bad + b.bad);
    }
  }
  return best?.lines;
}
