/**
 * md-column.ts — one column of a slide split by `<!-- col -->` / `<!-- before -->` / `<!-- card -->` …: its visuals and the
 * text around them. #1140: a column used to be read as EITHER a figure OR text, so the heading over a figure was dropped,
 * and only the slide's first image became an image. Now every line is one or the other, and nothing is left out.
 * Pure (R2).
 */
import type { FigureBlock } from "./slide-schema";
import type { ParseNotice } from "./parse-notice";
import { createLineAttacher, linesOf, type FigureLines } from "./figure-line-attach";
import { tableAt } from "./md-body-table";
import { linesToParagraphs, matchImageLine, mermaidToFigure } from "./md-slide-lines";
import { isFenceLine } from "./md-separators";
import { cutLines } from "./text-above";
import { LAYOUT_LANG } from "./layout-block-parse";

const FIGURE_LANGS: ReadonlySet<string> = new Set(["diagram", "mermaid-shapes", "mermaid"]);

/** `lines` (already trimmed) of the column with ordinal `idx`. `images` = false leaves image lines as text: the slide has a
 *  backdrop, which holds its one image field. */
export function parseColumn(lines: string[], idx: string, images: boolean, report: (n: ParseNotice) => void): { text: string[]; figures: FigureBlock[] } {
  const found: { figure: FigureBlock; own: FigureLines }[] = [];
  const text: string[] = [];
  const attach = createLineAttacher(report); // the mark / highlight lines right under a visual are its own
  const cuts: number[] = []; // where each figure stands in `text`
  const push = (figure: FigureBlock, own: FigureLines) => {
    found.push({ figure, own });
    cuts.push(text.length);
  };
  const add = (figure: FigureBlock) => {
    const own: FigureLines = {};
    push(figure, own);
    (figure.kind === "table" ? attach.tableTarget : attach.target)(own);
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (isFenceLine(line)) {
      const close = lines.findIndex((l, k) => k > i && isFenceLine(l));
      const lang = line.slice(3).trim().toLowerCase();
      const end = close < 0 ? lines.length - 1 : close;
      if (close >= 0 && FIGURE_LANGS.has(lang)) {
        const source = lines.slice(i + 1, close).join("\n");
        add(lang === "mermaid" ? mermaidToFigure(source, idx) : { kind: "diagram", yaml: source, placeholderIdx: idx });
      } else if (close >= 0 && lang === LAYOUT_LANG) { // #1327: drawn in the column; any other fence stays text
        attach.other();
        push({ kind: "code", content: lines.slice(i + 1, close).join("\n"), lang, placeholderIdx: idx }, {});
      } else {
        attach.other();
        text.push(...lines.slice(i, end + 1));
      }
      i = end;
      continue;
    }
    const table = tableAt(lines, i);
    if (table) {
      add({ kind: "table", ...table.table, placeholderIdx: idx });
      i += table.consumed - 1;
      continue;
    }
    if (attach.take(line)) continue;
    const image = images ? matchImageLine(line) : null;
    if (image && !image.behind) {
      add({ kind: "image", ...image, placeholderIdx: idx });
      continue;
    }
    if (line) attach.other();
    text.push(lines[i]);
  }
  // The blank lines around a figure go with it: left in the text they were an empty line that pushed it down the page.
  const { lines: kept, above } = cutLines(text, cuts);
  return { text: kept, figures: found.map(({ figure, own }, i) => ({ ...figure, ...linesOf([own]), ...aboveOf(kept, above[i]) }) as FigureBlock) };
}

/** `textAbove` of a figure with `lines` of its text above it, in paragraphs. */
const aboveOf = (text: string[], lines: number | undefined) => (lines === undefined ? {} : { textAbove: linesToParagraphs(text.slice(0, lines), { cellHeading: true }).length });
