/**
 * source-note.ts — the words of a `Source:` row drawn under the content, and how many lines they take. Read by the note
 * itself (field-rescue) and by the room kept for it (source-room), so the two never count differently (R8). Pure (R2).
 */
import type { Paragraph, PlaceholderContent, SlideIR } from "./slide-schema";
import { CAPTION_FONT_PT } from "./image-caption";
import { isFootNote, sourceLabelFor } from "./foot-notes";
import { wrapToWidth } from "./draw-target";

/** Note font size (pt) — as an image's caption: 9pt could not be read on a screen. */
export const NOTE_FONT_PT = CAPTION_FONT_PT;
/** Note box height (inches) for one line; fits the 0.25in gap between a report body and its footer band. */
export const NOTE_H = 0.25;
const NOTE_LINE_H = (NOTE_FONT_PT * 1.2) / 72;

const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("").trim();

/** What the note says: notes (※ …) first and the source, already named, after them; else the source with its name. */
export function sourceNoteText(slide: SlideIR, source: PlaceholderContent): string {
  const noted = source.paragraphs.some(isFootNote);
  const value = source.paragraphs.map(textOf).filter((t) => t !== "").join(noted ? "　" : " / ");
  return (noted ? "" : sourceLabelFor(value, slide)) + value;
}

/** The lines and the height (inches) of `text` in a note `w` inches wide (#1326: a source alone wraps too). */
export function noteSize(text: string, w: number): { lines: number; h: number } {
  const lines = Math.max(1, wrapToWidth(text, w * 72, NOTE_FONT_PT).length);
  return { lines, h: NOTE_H + (lines - 1) * NOTE_LINE_H };
}
