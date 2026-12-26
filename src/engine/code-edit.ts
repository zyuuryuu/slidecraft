/**
 * code-edit.ts — #989: what a code block's fence can hold, for the slide form. A text the fence cannot hold is
 * refused instead of being cut or turned into another kind of figure when the Markdown is read back. Pure (R2).
 */
import { LAYOUT_LANG } from "./layout-block-parse";

/** Fence words that are not code: a block with one of them reads back as a figure or a layout block. */
const FIGURE_LANGS: ReadonlySet<string> = new Set(["diagram", "mermaid", "mermaid-shapes", LAYOUT_LANG]);

/** The language as the parser reads it back; null = it would not be a code block any more. */
export function codeLang(text: string): string | null {
  const lang = text.replace(/`/g, "").trim().toLowerCase();
  return FIGURE_LANGS.has(lang) ? null : lang;
}

/** The code as the fence holds it; null = one of its lines would close the fence. */
export function codeContent(text: string): string | null {
  const content = text.replace(/\r\n?/g, "\n");
  return content.split("\n").some((l) => l.trim().startsWith("```")) ? null : content;
}
