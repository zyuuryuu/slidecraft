/**
 * unsent-edits.ts — #1019: what the human typed into a shared document and the host does not have yet, kept on ITS slide
 * when a new deck arrives from the host. An AI may have inserted, deleted or moved slides meanwhile: by its number alone the
 * edit would land on another slide. Pure.
 */
import type { DeckIR, SlideIR } from "../engine/slide-schema";
import { sameSlide } from "../engine/slide-sharing";

/** One slide's unsent edit: the slide as typed, and as the host had it when the typing began. `id` stays the same object while
 *  the slide moves and the typing goes on (#1304). */
export interface UnsentEdit { slide: SlideIR; from: SlideIR | undefined; id: object }
export type UnsentEdits = Map<number, UnsentEdit>;

/** The host's deck with the unsent edits on top, the edits at their new places, and how many had no slide left. An edit
 *  whose slide the AI rewrote in place stays there: what is being typed wins, and the AI is told (slide-changed). */
export function rebaseUnsent(next: DeckIR, unsent: UnsentEdits, sameLength: boolean): { deck: DeckIR; unsent: UnsentEdits; lost: number } {
  if (unsent.size === 0) return { deck: next, unsent, lost: 0 };
  const slides = [...next.slides];
  const moved: UnsentEdits = new Map();
  let lost = 0;
  for (const [index, { slide, from, id }] of unsent) {
    const same = (s: SlideIR | undefined): boolean => !!from && !!s && sameSlide(from, s);
    const hits = same(next.slides[index]) ? [index] : next.slides.flatMap((s, i) => (same(s) ? [i] : []));
    const at = hits.length === 1 ? hits[0] : sameLength && index < next.slides.length ? index : -1;
    if (at < 0) {
      lost++;
      continue;
    }
    slides[at] = slide;
    moved.set(at, { slide, from: next.slides[at], id });
  }
  return { deck: { ...next, slides }, unsent: moved, lost };
}
