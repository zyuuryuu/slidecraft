/**
 * md-slide-lines.ts — what one or a few lines of a slide body mean: a ```mermaid block, body paragraphs, an image line.
 * Split out of md-slide-parser.ts (R1) so that a whole slide and one column of it (md-column.ts) read them alike (R8).
 * Pure (R2).
 */
import type { DiagramBlock, MermaidBlock, ImageBlock, Paragraph, FigureBlock } from "./slide-schema";
import { isSafeImageSrc } from "./slide-schema";
import { mermaidToDiagramSpec, diagramSpecToYaml } from "./mermaid-to-diagram";
import { listLevels } from "./paragraph-nesting";
import { parseInline } from "./md-inline";
import { matchListItem } from "./list-markers";

/**
 * A ```mermaid FLOWCHART graduates to the canonical DiagramSpec (editable, native
 * PPTX shapes, one consistent look). Other Mermaid (sequence/class/…) can't yet be
 * modelled, so it stays as a mermaid-image fallback. Keeps a single render path for
 * the common case while nothing breaks for the rest.
 */
export function mermaidToFigure(mmd: string, placeholderIdx: string): FigureBlock {
  const spec = mermaidToDiagramSpec(mmd);
  if (spec) return { kind: "diagram", yaml: diagramSpecToYaml(spec), placeholderIdx } satisfies DiagramBlock & { kind: "diagram" };
  return { kind: "mermaid", mermaid: mmd, placeholderIdx } satisfies MermaidBlock & { kind: "mermaid" };
}

// ── Parse lines into paragraphs ──

/** Undo the serializer's `\<!-- … -->` escape (#165): a plain line's leading `\<` is the ONLY
 *  backslash form stripped here — no general backslash-escape mechanism (scope kept minimal, per
 *  the issue's confirmed fix). The serializer only ever emits this lead for a comment-only plain
 *  paragraph, so pre-existing visible text is never produced in this shape by round-tripping. */
function unescapeCommentLead(trimmed: string): string {
  return trimmed.startsWith("\\<") ? trimmed.slice(1) : trimmed;
}

export function linesToParagraphs(lines: string[], opts?: { cellHeading?: boolean }): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  const levels = listLevels();
  for (const line of lines) {
    let trimmed = line.trim();
    if (trimmed === "") {
      paragraphs.push({ segments: [{ text: "" }] });
      continue;
    }
    // Blockquote marker → plain body text. Blockquotes consumed as a subtitle
    // are handled upstream; any that reach here would otherwise render the
    // literal '>' onto the slide, so strip the leading marker.
    const quoteMatch = trimmed.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      trimmed = quoteMatch[1];
      if (trimmed === "") {
        paragraphs.push({ segments: [{ text: "" }] });
        continue;
      }
    }
    // `### …` → a GROUP heading (card/step) — the group's title line. Inside a group CELL
    // (opts.cellHeading), `## …` gets the same promotion (#102): the #/##/### convention is
    // title/subtitle at the slide's top level, but a cell has no subtitle slot, so a bare `##`
    // there has no valid meaning other than "this cell's heading" and would otherwise print
    // literally. Round-trip is stable because a heading paragraph always serializes as `### `
    // (md-serializer-shared), regardless of which marker it was parsed from.
    const headingMatch = opts?.cellHeading ? trimmed.match(/^#{2,3}\s+(.*)/) : trimmed.match(/^###\s+(.*)/);
    if (headingMatch) {
      levels.text(trimmed);
      paragraphs.push({ segments: parseInline(headingMatch[1] || " "), heading: true });
      continue;
    }
    const item = matchListItem(trimmed); // `-`/`*`, or `1.`/`1)` = ordered (#394, list-markers)
    if (item) {
      // Nesting depth from the ORIGINAL line's leading whitespace (#103) — clamped to
      // MAX_NEST_LEVEL rather than dropped (no-silent-drop), 0 stays field-absent (byte-identical
      // for existing flat decks).
      const level = levels.item(line);
      paragraphs.push({
        segments: parseInline(item.content),
        bullet: true,
        ...(level > 0 ? { level } : {}),
        ...(item.ordered ? { ordered: true } : {}),
      });
    } else {
      levels.text(line);
      paragraphs.push({ segments: parseInline(unescapeCommentLead(trimmed)) });
    }
  }
  return paragraphs;
}

/** Parse an image's `{x=…,y=…,w=…,h=…,fit=cover,ar=…}` attr suffix → geometry override (案B). rect
 *  is set only when all four of x/y/w/h are present (a partial rect is meaningless). Unknown keys are
 *  ignored; malformed numbers are dropped. Inverse of md-serializer.imageAttrs. */
function parseImageAttrs(s: string | undefined): Pick<ImageBlock, "rect" | "fit" | "aspect" | "behind"> {
  if (!s) return {};
  const kv: Record<string, string> = {};
  for (const part of s.split(",")) {
    const eq = part.indexOf("=");
    if (eq > 0) kv[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  const num = (k: string): number | undefined => {
    const v = Number(kv[k]);
    return kv[k] !== undefined && Number.isFinite(v) ? v : undefined;
  };
  const out: Pick<ImageBlock, "rect" | "fit" | "aspect" | "behind"> = {};
  const [x, y, w, h] = [num("x"), num("y"), num("w"), num("h")];
  if (x !== undefined && y !== undefined && w !== undefined && h !== undefined) out.rect = { x, y, w, h };
  if (kv.fit === "contain" || kv.fit === "cover") out.fit = kv.fit;
  const ar = num("ar");
  if (ar !== undefined && ar > 0) out.aspect = ar;
  if (kv.behind === "1") out.behind = true;
  return out;
}

/** A line that is ONLY `![alt](src){…}` → an image block (with its geometry/behind attrs), else null.
 *  The src is non-greedy so a trailing `{…}` attr suffix isn't swallowed (data URIs contain no `)`). */
const IMAGE_LINE_RE = /^!\[([^\]]*)\]\(([^)]+?)\)(?:\{([^}]*)\})?$/;
export function matchImageLine(trimmed: string): ImageBlock | null {
  const m = trimmed.match(IMAGE_LINE_RE);
  // Only a SAFE data:image src becomes an image; an unsafe src (javascript:/remote/relative) returns
  // null → the line falls through to plain text, never a rendered <img> (M6 — see isSafeImageSrc).
  if (!m || !isSafeImageSrc(m[2])) return null;
  return { src: m[2], alt: m[1], placeholderIdx: "1", ...parseImageAttrs(m[3]) };
}
