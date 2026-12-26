/**
 * md-parser.ts — Parse Markdown into SlideIR[] for PPTX generation.
 *
 * Markdown conventions:
 *   ---                        slide separator (also YAML front matter fence)
 *   <!-- slide: LayoutName --> layout directive
 *   # Heading                  slide title (idx 15) or ctrTitle (idx 0) for title layouts
 *   ## Heading                 subtitle mapped to idx 1 for title layouts
 *   > Blockquote               slide subtitle (idx 16)
 *   <!-- col -->               column separator (idx 1, 2, 3, ...)
 *   <!-- kpi -->               KPI separator (idx 1, 2, ...)
 *   <!-- step -->              process step separator (idx 1, 2, ...)
 *   **bold**  *italic*         inline formatting
 *   - item                     bullet list
 *   Category: / Date: / Footer:   title slide meta fields (Meta:/Summary: are plain body)
 *   Takeaway: / Source: / Kicker:  field rows → callout / source / kicker slot (field-rows.ts, #397/#398/#404)
 *   ```diagram ... ```           embedded diagram (DiagramSpec YAML)
 */

import type { DeckIR, SlideIR } from "./slide-schema";
import { parseSlideBlock } from "./md-slide-parser";
import { commentUnitEnd } from "./md-comments";
import { isFenceLine, isSlideSeparator } from "./md-separators";
import type { LayoutRoleLookup } from "./slide-roles";
import type { ParseNotice, SlideParseNotice } from "./parse-notice";

// ── Extract YAML front matter ──

function extractFrontMatter(md: string): {
  frontMatter: Record<string, string>;
  body: string;
} {
  const fmMatch = md.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!fmMatch) return { frontMatter: {}, body: md };

  const frontMatter: Record<string, string> = {};
  for (const line of fmMatch[1].split("\n")) {
    const m = line.match(/^(\w+):\s*(.+)/);
    if (m) frontMatter[m[1]] = m[2];
  }

  return { frontMatter, body: fmMatch[2] };
}

// ── Main parser ──

/** `catalog`（任意, #453）: 渡すと実名 pin の title 名前空間判定に解決レイアウトの role を使う
 *  （slide-roles.isTitleNamespace）。無しのパースは従来どおり byte-identical。 */
export function parseMd(md: string, catalog?: LayoutRoleLookup): DeckIR {
  return parseMdReport(md, catalog).deck;
}

/** As parseMd, but ALSO report the ParseNotice[] the parser raised along the way — fallbacks (like a
 *  dropped 2nd table, #148) that are only knowable AT parse time, since the raw dropped lines don't
 *  survive into SlideIR. Mirrors distillDeckReport's `{ deck, ... }` side-channel shape. */
export function parseMdReport(rawMd: string, catalog?: LayoutRoleLookup): { deck: DeckIR; notices: SlideParseNotice[] } {
  // Windows 由来の CRLF は行数を変えずに正規化する（sourceLine 計算は行数に依存するため影響なし）。
  // これにより front matter / layout directive の raw 行照合（`\n$` 前提の正規表現）が LF と同様に効く（#164）。
  const md = rawMd.replace(/\r\n/g, "\n");
  const { frontMatter, body } = extractFrontMatter(md);

  const allLines = body.split("\n");
  const slideBlocks: { lines: string[]; startLine: number }[] = [];

  let currentLines: string[] = [];
  let currentStart = 1; // 1-based line number

  // If front matter was present, offset line numbers
  const lineOffset = md !== body
    ? md.split("\n").indexOf(allLines[0]) + 1
    : 1;

  let inFence = false;
  let commentEnd = -1; // #591: last line of the wholly-comment unit we are inside (−1 = none)
  for (let i = 0; i < allLines.length; i++) {
    const line = allLines[i];

    // #591: a multi-line comment confirmed to close (#588's unit, shared judgment — R8) is comment
    // content through its closer: its `---` / ``` neither split nor toggle a fence. An UNCLOSED `<!--`
    // is not a unit, so its `---` still splits (one missing `-->` must not swallow the deck).
    if (!inFence && i > commentEnd) commentEnd = commentUnitEnd(allLines, i);
    if (i <= commentEnd) {
      if (currentLines.length === 0) currentStart = lineOffset + i;
      currentLines.push(line);
      continue;
    }

    // Track fenced code blocks so a "---" INSIDE a ```diagram/```mermaid block
    // (a YAML document marker, or Mermaid frontmatter "---\ntitle:…\n---") is NOT
    // mistaken for a slide separator — which would tear the figure in half.
    if (isFenceLine(line)) {
      inFence = !inFence;
    }

    // --- as slide separator (only outside a fenced block)
    if (!inFence && isSlideSeparator(line)) {
      if (currentLines.length > 0) {
        slideBlocks.push({
          lines: currentLines,
          startLine: currentStart,
        });
      }
      currentLines = [];
      currentStart = lineOffset + i + 1;
      continue;
    }

    if (currentLines.length === 0) {
      currentStart = lineOffset + i;
    }
    currentLines.push(line);
  }

  // Don't forget the last block
  if (currentLines.length > 0) {
    slideBlocks.push({ lines: currentLines, startLine: currentStart });
  }

  // Parse each block into a SlideIR
  const slides: SlideIR[] = [];
  const notices: SlideParseNotice[] = [];
  for (const block of slideBlocks) {
    const blockNotices: ParseNotice[] = [];
    const slide = parseSlideBlock(block.lines, block.startLine, blockNotices, catalog);
    if (slide) {
      const slideIndex = slides.length;
      slides.push(slide);
      for (const n of blockNotices) notices.push({ ...n, slideIndex });
    }
  }

  // If no slides were produced, create a minimal one
  if (slides.length === 0) {
    slides.push({
      layout: "auto",
      placeholders: [],
      sourceLineStart: 1,
    });
  }

  return {
    deck: { template: frontMatter.template, slides },
    notices,
  };
}
