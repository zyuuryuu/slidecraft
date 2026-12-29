/**
 * field-read.ts — the text typed for ONE content of a slide → its paragraphs, for the form's fields and the AI's setField
 * alike (R8). A title, subtitle, takeaway, date … is a line of text, as the Markdown reader takes it: "2. 課題" is a title
 * that starts with a number, not the second item of a list (#1306). Only bodies have lists and headings. Pure logic (R2).
 */
import type { Paragraph } from "./slide-schema";
import { textToParagraphs } from "./field-text";
import { parseInline } from "./md-inline";
import { slideIdxRole } from "./template-catalog";

export function readFieldText(idx: string, text: string): Paragraph[] {
  // idx 1 is a cover's subtitle too, but the reader takes lists there; "other" = a box of the template's own.
  const role = slideIdxRole(idx, false);
  return role === "body" || role === "other" ? textToParagraphs(text) : text.split("\n").map((line) => ({ segments: parseInline(line) }));
}
