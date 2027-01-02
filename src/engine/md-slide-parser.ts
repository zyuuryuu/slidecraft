/**
 * md-slide-parser.ts — Parse ONE slide block (between `---` separators) into a
 * SlideIR: title/subtitle/fields, columns/KPI/step separators, bullet paragraphs,
 * inline runs (md-inline), and embedded diagram/mermaid figures. Split out
 * of md-parser.ts (R1); md-parser owns front-matter + block-splitting orchestration.
 */
import { siblingHeadings } from "./sibling-headings";
import { readLayoutName } from "./layout-name";
import type { SlideIR, DiagramBlock, ImageBlock, PlaceholderContent, FigureBlock } from "./slide-schema";
import { linesToParagraphs, matchImageLine, mermaidToFigure } from "./md-slide-lines";
import { parseColumn } from "./md-column";
import { columnWidthsField, detectSeparator, splitBySeparator, titleOfColumns, trimBodyLines, matchSeparator } from "./md-separators";
import { extractBodyTables } from "./md-body-table";
import { cutLines } from "./text-above";
import { figureFields } from "./slide-figures";
import { createLineAttacher, isFigureLine, linesOf, reportOrphans, type FigureLines } from "./figure-line-attach";
import { isTableRow } from "./md-table";
import { isTitleNamespace, metaFieldIdx, TITLE_NS, CONTENT_NS, type LayoutRoleLookup } from "./slide-roles";
import type { ParseNotice } from "./parse-notice";
import { FIELD_ROWS, matchFieldRow, type FieldKind } from "./field-rows";
import { parseInline } from "./md-inline";
import { stripCommentOnlyLines } from "./md-comments";
import { unescapeNoteLine } from "./notes-escape";
import { extractSlideMarker, extractArrangeMarker, splitQuoteAttribution } from "./slide-markers";

/** The mark / highlight lines under a body table row (`at` = its bodyLines index), matched to the table later. */
type TableLineHolder = FigureLines & { at: number };

// ── Title slide field → placeholder idx mapping ──

// Title-slide metadata (Category/Date/Footer) → idx is defined in slide-roles (metaFieldIdx), the
// single source of truth. (Meta/Summary were previously mapped to "11" too — colliding with Date and
// dropping one — so they're no longer special-cased; "Meta:"/"Summary:" lines fall through to body.)

// ── Speaker notes (#150 / ADR-0032 D1) ──

/** The bare `<!-- note -->` marker: everything after it (to the slide's end) is speaker notes. */
const NOTE_MARKER_RE = /^<!--\s*note\s*-->$/;

// ── Section / TOC declarations (#151 / ADR-0032 D2) ──

/** `<!-- section -->` — declares THIS authored slide as a chapter cover (a slide ATTRIBUTE,
 *  not an in-slide separator). `<!-- toc -->` — a block holding ONLY this marker becomes the
 *  derived table-of-contents slide (content re-derived from section-tagged slides). */
const SECTION_MARKER_RE = /^<!--\s*section\s*-->$/;
const TOC_MARKER_RE = /^<!--\s*toc\s*-->$/;

/** Remove fence-external `<!-- section -->` lines, reporting whether any was present. A stray
 *  fence-external `<!-- toc -->` on a slide that has OTHER content is dropped the same way
 *  (#147-consistent: a misplaced marker vanishes rather than rendering as literal text). */
function extractSectionFlag(lines: string[]): { content: string[]; sectionBreak: boolean } {
  let sectionBreak = false;
  let inFence = false;
  const content = lines.filter((ln) => {
    const t = ln.trim();
    if (t.startsWith("```")) {
      inFence = !inFence;
      return true;
    }
    if (!inFence && SECTION_MARKER_RE.test(t)) {
      sectionBreak = true;
      return false;
    }
    if (!inFence && TOC_MARKER_RE.test(t)) return false; // toc-only blocks return earlier; here it's stray
    return true;
  });
  return { content, sectionBreak };
}

/** Split a slide block at the first fence-external `<!-- note -->` marker. Fence-aware so a
 *  comment-looking line inside ``` stays code (#147 と同じ理由). Marker absent → notes: null. */
function splitNoteLines(lines: string[]): { content: string[]; notes: string[] | null } {
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith("```")) inFence = !inFence;
    else if (!inFence && NOTE_MARKER_RE.test(t)) {
      return { content: lines.slice(0, i), notes: lines.slice(i + 1) };
    }
  }
  return { content: lines, notes: null };
}

// ── Parse a single slide block ──

export function parseSlideBlock(
  lines: string[],
  startLine: number,
  notices?: ParseNotice[],
  catalog?: LayoutRoleLookup,
): SlideIR | null {
  // sourceLineStart/End must span the ORIGINAL block — useDeckRevise slices the raw
  // Markdown by these — so capture the length before comment lines are stripped.
  const sourceLen = lines.length;
  lines = stripCommentOnlyLines(lines);

  // `<!-- toc -->` のみのブロック → 導出専用の派生スライド（内容は消費点で毎回再導出、#151）。
  const nonBlank = lines.map((l) => l.trim()).filter((l) => l !== "");
  if (nonBlank.length === 1 && TOC_MARKER_RE.test(nonBlank[0])) {
    return {
      layout: "auto",
      placeholders: [],
      derived: "toc",
      sourceLineStart: startLine,
      sourceLineEnd: startLine + sourceLen - 1,
    };
  }

  // `<!-- note -->` 以降スライド末尾まではスピーカーノート（本文パースの前に切り離す）。
  const noteSplit = splitNoteLines(lines);
  const notes = noteSplit.notes ? linesToParagraphs(trimBodyLines(noteSplit.notes).map(unescapeNoteLine)) : undefined;
  // `<!-- section -->` は章境界の宣言（スライド属性）— 本文から取り除きフラグ化（#151）。
  const sectionSplit = extractSectionFlag(noteSplit.content);
  // `<!-- statement -->` / `<!-- quote -->` も同じくスライド属性（#593）— 本文から取り除き groupKind へ。
  const markerSplit = extractSlideMarker(sectionSplit.content);
  // `<!-- arrange: stack|fill -->`（#855）: 本文と図・表の並べ方 — スライド属性として取り除き arrange へ。
  const arrangeSplit = extractArrangeMarker(markerSplit.content);
  lines = arrangeSplit.content;
  const sectionBreak = sectionSplit.sectionBreak;
  let layout = "auto";
  const placeholders: PlaceholderContent[] = [];
  let title: string | undefined;
  let subtitle: string | undefined;
  const bodyLines: string[] = [];
  const titleFields: Record<string, string> = {};
  // #392: every body visual (diagram / mermaid / table / code / non-behind image) with its source
  // position, sorted at the end → `figures` (≥2) + the first-of-kind singular fields (slide-figures).
  // Nothing of the same kind is overwritten any more (the #391/#412 "last wins" drops are gone).
  const visuals: { f: FigureBlock; pos: number }[] = [];
  let image: ImageBlock | undefined; // the slide's FIRST image line (body image or behind backdrop)
  // #397/#398 field rows (`Takeaway:` / `Source:`) → their own canonical content (field-rows.ts), never
  // body. Repeated rows of one kind stack as paragraphs (no silent drop). Namespace-neutral (unlike meta).
  const fieldRows: { kind: FieldKind; value: string }[] = [];
  const pushFieldRows = () => {
    for (const { kind } of FIELD_ROWS) {
      const rows = fieldRows.filter((r) => r.kind === kind);
      if (rows.length) placeholders.push({ idx: kind, paragraphs: rows.map((r) => ({ segments: parseInline(r.value) })) });
    }
  };
  // #858 / ADR-0050: `<!-- mark: … -->` / `<!-- highlight: … -->` lines attach to the figure just above (figure-line-attach).
  const lineDropped = (n: ParseNotice) => { notices?.push(n); };
  const marks = createLineAttacher(lineDropped);
  const tableLines: TableLineHolder[] = []; // lines under a body table row, by its bodyLines index
  let cursor = 0;

  // Skip leading blank lines — a "---" split leaves one at the top of each block,
  // which would otherwise hide the layout directive and the subtitle blockquote.
  while (cursor < lines.length && lines[cursor].trim() === "") cursor++;

  // Check for layout directive (on the first non-blank line)
  const layoutMatch = lines[cursor]?.match(/^<!--\s*slide:\s*(.+?)\s*-->$/);
  if (layoutMatch) {
    layout = readLayoutName(layoutMatch[1]); // #1047: a pin written by an older version has `&#xA;` / `&amp;`
    cursor++;
  }

  // Check for section separators (col/kpi/step)
  const separatorType = detectSeparator(lines.slice(cursor));

  if (separatorType) {
    // Parse heading first
    const { title: heading, before, early, next } = titleOfColumns(lines, cursor, separatorType);
    title = heading;
    cursor = next;

    // Check for subtitle (blockquote after heading), skipping any blank lines.
    while (cursor < lines.length && lines[cursor].trim() === "") cursor++;
    if (cursor < lines.length && lines[cursor].trim().startsWith("> ")) {
      subtitle = lines[cursor].trim().replace(/^>\s*/, "");
      cursor++;
    }

    // A standalone image line (e.g. a 最背面 backdrop) can appear on a GROUPED slide too — pull it out
    // BEFORE section-splitting so it isn't absorbed into the last column (round-trip).
    // Field rows are slide-level, so they're lifted out of the columns the same way (fence-aware: a
    // `source:` key inside a column's ```diagram YAML stays YAML).
    const groupContent: string[] = [];
    let groupFence = false;
    let underImage = false; // the hoisted image is the line above: its marks are lifted with it; a column figure's stay in the column
    let head = 0; // where the lines after the title start in groupContent
    for (const [n, ln] of [...before, ...lines.slice(cursor)].entries()) {
      if (n === before.length) head = groupContent.length;
      if (ln.trim().startsWith("```")) groupFence = !groupFence;
      if (!groupFence && isFigureLine(ln.trim()) && (underImage || !groupContent.some((l) => matchSeparator(l)))) { marks.take(ln.trim()); continue; }
      if (ln.trim()) { marks.other(); underImage = false; }
      const row = groupFence ? null : matchFieldRow(ln.trim());
      if (row) { fieldRows.push(row); continue; }
      const img = matchImageLine(ln.trim());
      // A body image inside a column stays there (parseColumn); a backdrop is the slide's wherever it is written.
      if (img && !image && (img.behind || !groupContent.some((l) => matchSeparator(l)?.type === separatorType))) { if (!img.behind) marks.target(img); underImage = true; image = img; continue; }
      groupContent.push(ln);
    }

    // Split remaining content by separator
    const first = groupContent.slice(head).find((l) => l.trim() !== "");
    if (early && first && !matchSeparator(first)) groupContent.splice(head, 0, early); // it opens the first cell, which has no marker of its own
    const { sections, currentSections, leading, widths } = splitBySeparator(groupContent, separatorType);
    if (widths.includes("invalid")) notices?.push({ kind: "column-width-invalid" });
    // #451: body before the FIRST separator is dropped (each section starts at its marker) — title/
    // subtitle/field rows/backdrop are already consumed above, so any non-blank line left here is
    // author text that silently vanishes. Only the parser sees these raw lines, hence a notice.
    if (leading.some((l) => l.trim() !== "")) notices?.push({ kind: "pre-separator-dropped", detail: separatorType });

    if (title) {
      placeholders.push({
        idx: "15",
        paragraphs: [{ segments: parseInline(title) }],
      });
    }
    if (subtitle) {
      placeholders.push({
        idx: "16",
        paragraphs: [{ segments: parseInline(subtitle) }],
      });
    }

    sections.forEach((sectionLines, i) => {
      const colIdx = String(i + 1);
      // A column holds text, visuals (diagram / mermaid / table #100 / image) or both (#1140), all bound to THIS column's idx.
      const { text, figures } = parseColumn(trimBodyLines(sectionLines), colIdx, !image?.behind, lineDropped);
      visuals.push(...figures.map((f) => ({ f, pos: i })));
      const paras = linesToParagraphs(text, { cellHeading: true });
      if (paras.length > 0) placeholders.push({ idx: colIdx, paragraphs: paras });
    });
    pushFieldRows();
    // An image written before the 1st separator is a visual of the slide, ahead of the columns' own.
    if (image && !image.behind) visuals.push({ f: { kind: "image", ...image }, pos: -1 });

    if (placeholders.length === 0 && visuals.length === 0 && !image && !notes?.length) return null;
    const { diagram, mermaidBlock, table, code, figures, image: colImage } = figureFields(visuals.sort((a, b) => a.pos - b.pos).map((v) => v.f));
    image ??= colImage;

    return {
      layout,
      placeholders,
      ...(diagram ? { diagram } : {}),
      ...(mermaidBlock ? { mermaidBlock } : {}),
      ...(table ? { table } : {}),
      ...(code ? { code } : {}), // a ```layout block in a column
      ...(image ? { image } : {}), // a 最背面 backdrop can ride a grouped slide too
      ...(figures ? { figures } : {}),
      ...(notes?.length ? { notes } : {}),
      ...(sectionBreak ? { sectionBreak: true } : {}),
      // The separator KIND is a layout-selection hint (card → card layout, step → process). "col"
      // is plain columns and carries no hint.
      // A statement/quote marker on a grouped slide is superseded by the separator kind (contradictory input).
      ...(separatorType !== "col" ? { groupKind: separatorType } : {}),
      ...(currentSections.length ? { currentSteps: currentSections } : {}), // `<!-- step * -->` (#401)
      ...columnWidthsField(widths), // `<!-- col width=40% -->` (ADR-0056)
      sourceLineStart: startLine,
      sourceLineEnd: startLine + sourceLen - 1,
    };
  }

  // Standard parsing (no separators). A quote's attribution line (—/―/--, last line) → idx 2 (#593).
  const quote = markerSplit.marker === "quote" ? splitQuoteAttribution(lines) : undefined;
  lines = siblingHeadings(quote ? quote.content : lines); // #1193: several `##` are the page's sections
  let inCodeBlock = false;
  let codeBlockLang = "";
  let codeBlockLines: string[] = [];

  // Commit the current fence's accumulated lines to diagram/mermaid/code. Shared by the closing-fence
  // branch AND the EOF flush (#89) so an UNCLOSED fence's content isn't silently dropped.
  // Position = between the body lines collected so far (a table starting at that line sorts after it).
  const commitCodeBlock = () => {
    const pos = bodyLines.length - 0.5;
    if (codeBlockLang === "diagram" || codeBlockLang === "mermaid-shapes") {
      const f: DiagramBlock & { kind: "diagram" } = { kind: "diagram", yaml: codeBlockLines.join("\n"), placeholderIdx: "1" };
      visuals.push({ f, pos });
      marks.target(f); // #858: `<!-- mark: … node=… -->` lines right after the fence
    } else if (codeBlockLang === "mermaid") {
      const f = mermaidToFigure(codeBlockLines.join("\n"), "1");
      visuals.push({ f, pos });
      if (f.kind !== "code") marks.target(f);
    } else if (codeBlockLines.length > 0) {
      // Any OTHER fence (```yaml / ```python / ```log / ```) is CODE/LOG — a monospace body.
      visuals.push({ f: { kind: "code", content: codeBlockLines.join("\n"), lang: codeBlockLang || undefined, placeholderIdx: "1" }, pos });
    }
  };

  for (let i = cursor; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!inCodeBlock) {
      if (marks.take(trimmed)) continue;
      if (trimmed) marks.other();
    }

    // ``` fenced code block detection
    if (trimmed.startsWith("```")) {
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeBlockLang = trimmed.slice(3).trim().toLowerCase();
        codeBlockLines = [];
        continue;
      } else {
        // End of code block — commit it (diagram / mermaid / code).
        commitCodeBlock();
        inCodeBlock = false;
        codeBlockLang = "";
        codeBlockLines = [];
        continue;
      }
    }

    if (inCodeBlock) {
      codeBlockLines.push(line);
      continue;
    }

    // # Heading → title
    if (trimmed.match(/^#\s+/) && !title) {
      title = trimmed.replace(/^#+\s+/, "");
      continue;
    }

    // ## Heading → subtitle (for title layouts) or treated as subtitle
    if (trimmed.match(/^##\s+/) && !subtitle) {
      subtitle = trimmed.replace(/^#+\s+/, "");
      continue;
    }

    // > Blockquote → subtitle (after the title, before any real body content).
    // Allow leading blank lines (e.g. the blank a "---" split leaves at the top of
    // a block) — otherwise the subtitle leaks into the body.
    if (
      trimmed.startsWith("> ") &&
      title &&
      !subtitle &&
      bodyLines.every((l) => l.trim() === "")
    ) {
      subtitle = trimmed.replace(/^>\s*/, "");
      continue;
    }

    const row = matchFieldRow(trimmed);
    if (row) {
      fieldRows.push(row);
      continue;
    }

    // Key: Value fields (for title layouts)
    const fieldMatch = trimmed.match(/^(Category|Date|Footer):\s*(.+)/i);
    if (fieldMatch) {
      titleFields[fieldMatch[1].toLowerCase()] = fieldMatch[2];
      continue;
    }

    // ![alt](src) ALONE on a line → an embedded image (data URI or path). Fills body region 1.
    // An optional `{x=…,y=…,w=…,h=…,fit=cover,ar=…,behind=1}` suffix carries geometry/layer attrs (案B).
    // The first image line becomes the image (body or behind); #392: further BODY images join the
    // visuals when the first was a body image too. Any other image line falls through to body text.
    const img = matchImageLine(trimmed);
    if (img && (!image || (!image.behind && !img.behind))) {
      image ??= img;
      if (!img.behind) {
        const f = { kind: "image" as const, ...img };
        visuals.push({ f, pos: bodyLines.length - 0.5 });
        marks.target(img, f);
      }
      continue;
    }

    // Everything else → body. A table row may be followed by marks (#858) — matched to its table below.
    if (isTableRow(trimmed)) {
      const holder: TableLineHolder = { at: bodyLines.length };
      tableLines.push(holder);
      marks.tableTarget(holder);
    }
    bodyLines.push(line);
  }

  // #89 no-silent-drop: an UNCLOSED diagram/mermaid/code fence (e.g. from the docs nested-fence copy
  // bug #88, where the inner closing ``` was consumed by the outer markdown fence) leaves inCodeBlock
  // true here. Commit it as if the fence closed at slide end, rather than dropping the lines silently.
  if (inCodeBlock) commitCodeBlock();

  // Determine the placeholder namespace (title vs content) — the SINGLE shared rule (slide-roles):
  // a Title/Closing layout OR the presence of any meta field promotes the slide to the title
  // namespace; with a catalog, so does a pin whose resolved layout ROLE is title/closing (#453).
  const isTitle = isTitleNamespace(layout, Object.keys(titleFields).length > 0, catalog);
  const ns = isTitle ? TITLE_NS : CONTENT_NS;

  // Build placeholders: # → title idx, ## / > → subtitle idx (namespace-dependent).
  if (title) placeholders.push({ idx: ns.title, paragraphs: [{ segments: parseInline(title) }] });
  if (subtitle) placeholders.push({ idx: ns.subtitle, paragraphs: [{ segments: parseInline(subtitle) }] });
  if (isTitle) {
    // Title-slide metadata (Category/Date/Footer) → its canonical meta idx.
    for (const [field, value] of Object.entries(titleFields)) {
      const idx = metaFieldIdx(field);
      if (idx) placeholders.push({ idx, paragraphs: [{ segments: parseInline(value) }] });
    }
  }
  pushFieldRows();

  // Body: a GFM table becomes a NATIVE table block (fills body region 1 by default); otherwise
  // the body lines become bullet/text paragraphs (idx 1). A single table COEXISTS with any
  // surrounding prose (#101 no-silent-drop, md-body-table.extractBodyTable) — the leftover text
  // is merged into idx "1" the same way plain body text is, appending to an EXISTING idx "1" (a
  // title layout's subtitle) rather than creating a duplicate the serializer would silently drop.
  const trimmedBody = trimBodyLines(bodyLines);
  const { tables, leftover: rest, leftoverAt } = extractBodyTables(trimmedBody);
  const lead = bodyLines.findIndex((l) => l.trim() !== ""); // trimBodyLines' offset into bodyLines
  const under = (h: TableLineHolder, t: { start: number; end: number }) => h.at >= lead + t.start && h.at < lead + t.end;
  for (const t of tables) {
    visuals.push({ f: { kind: "table", ...t.table, ...linesOf(tableLines.filter((h) => under(h, t))) }, pos: lead + t.start });
  }
  // A `|…|` line that was not a table after all: its lines have nothing to sit on (never silent).
  reportOrphans(tableLines.filter((h) => !tables.some((t) => under(h, t))), lineDropped);
  // #1325: where each figure stands in the text that is left (`pos` counts bodyLines, -0.5 = between two of them).
  const { lines: leftover, above } = cutLines(rest, isTitle ? [] : visuals.map(({ pos }) => leftoverAt.filter((i) => lead + i < pos).length));
  visuals.forEach((v, i) => { if (above[i] !== undefined) v.f = { ...v.f, textAbove: linesToParagraphs(leftover.slice(0, above[i])).length }; });
  if (leftover.length > 0) {
    const bodyParas = linesToParagraphs(leftover);
    const existing = placeholders.find((p) => p.idx === "1");
    if (existing) existing.paragraphs.push(...bodyParas);
    else placeholders.push({ idx: "1", paragraphs: bodyParas });
  }
  if (quote?.attribution) placeholders.push({ idx: "2", paragraphs: [{ segments: parseInline(quote.attribution) }] });

  if (placeholders.length === 0 && visuals.length === 0 && !image && !notes?.length) return null;

  // Diagram/mermaid + body text on one slide → put the visual in the 2nd region
  // (idx 2) so it sits BESIDE the bullets (idx 1) instead of replacing them.
  // #390: a table / code block beside body text gets the same treatment — at idx 1 it would share the
  // bullets' region, where export skips (table) or overwrites (code) the text silently. Content
  // namespace only: in the title namespace idx 1 is the SUBTITLE, not a body region to sit beside.
  // #392: applied to EVERY visual of the kind, so the singular field and `figures` agree.
  const hasBodyText = placeholders.some((p) => p.idx === "1");
  const shift = (f: FigureBlock): FigureBlock =>
    hasBodyText && (f.kind === "diagram" || f.kind === "mermaid" || (!isTitle && (f.kind === "table" || f.kind === "code")))
      ? { ...f, placeholderIdx: "2" }
      : f;
  const ff = figureFields(visuals.sort((a, b) => a.pos - b.pos).map((v) => shift(v.f)));

  return {
    layout,
    placeholders,
    diagram: ff.diagram,
    mermaidBlock: ff.mermaidBlock,
    ...(ff.table ? { table: ff.table } : {}),
    ...(ff.code ? { code: ff.code } : {}),
    ...(image ? { image } : {}),
    ...(ff.figures ? { figures: ff.figures } : {}),
    ...(notes?.length ? { notes } : {}),
    ...(sectionBreak ? { sectionBreak: true } : {}),
    ...(markerSplit.marker ? { groupKind: markerSplit.marker } : {}),
    ...(arrangeSplit.arrange ? { arrange: arrangeSplit.arrange } : {}),
    sourceLineStart: startLine,
    sourceLineEnd: startLine + sourceLen - 1,
  };
}

