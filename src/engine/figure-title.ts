/**
 * figure-title.ts — #1118: a figure's own `title` as a small heading above it, when the slide holds two or more visuals
 * (two pies 「2024年度」「2025年度」 cannot be told apart without it). A lone figure has the slide's title over it, so
 * its own is not drawn; figure-lost-text reports it when the slide does not say it. A lone pie is the exception: the
 * other charts write what they count themselves (「削減額の内訳（%）」), a pie cannot, and its numbers have no axis to say it.
 *
 * The heading takes its height from the top of the figure's box. figureRegions applies that once, so the export, the
 * preview, the marks and the checks all read the same smaller box, and the heading is a layer of its own that works the
 * same over shapes and over a native chart (R8). Figures side by side give up the same height, titled or not, to stay
 * level with each other. A type that writes its title itself (radar, scatter, xychart) leaves it to the heading there
 * (FigureBox.headed), so that all headings of a slide look alike.
 *
 * Pure (R2).
 */
import type { SlideIR, FigureBlock } from "./slide-schema";
import type { DiagramSpec } from "./schema";
import type { FigureRegion } from "./visual-placement";
import { wrapToWidth, type Box, type DrawTarget } from "./draw-target";
import { bareTextColor, type ThemeConfig } from "./theme";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { mermaidToDiagramSpec } from "./mermaid-to-diagram";
import { slideFigures } from "./slide-figures";
import { slideRoleContent } from "./title-fit";

const squeeze = (s: string) => s.replace(/\s+/g, "");

export interface FigureTitle { lines: string[]; pt: number; box: Box }

const TITLE_PT = 14;
const MIN_PT = 10;
const LINE_EM = 1.35; // height of one line, for Japanese typefaces too
const FILL = 0.96; // of the width a line may take: the estimate is not exact
const GAP = 0.08; // inches under the heading
const MAX_SHARE = 1 / 3; // of the figure's box
const ROLE_LABEL_ROOM = 1.2; // a Before / After label may hang on the box's top right corner (before-after)
const SAME_ROW = 0.1; // inches

/** The spec of a figure drawn as shapes or as a native chart; undefined for any other visual. */
export const figureSpec = (f: FigureBlock): DiagramSpec | undefined =>
  f.kind === "diagram" ? parseDiagramYaml(f.yaml) : f.kind === "mermaid" ? mermaidToDiagramSpec(f.mermaid) ?? undefined : undefined;

/** The heading each visual of the slide gets, in slideFigures order; undefined = none. */
export function figureHeadings(slide: SlideIR): (string | undefined)[] {
  const figures = slideFigures(slide);
  const slideTitle = (slideRoleContent(slide, "title")?.paragraphs ?? []).map((p) => p.segments.map((s) => s.text).join("")).join("").trim();
  return figures.map((f) => {
    const source = f.kind === "diagram" ? f.yaml : f.kind === "mermaid" ? f.mermaid : "";
    if (!source.includes("title")) return undefined; // most figures: nothing to parse
    const spec = figureSpec(f);
    const title = spec?.title?.trim();
    if (!spec || !title || title === slideTitle) return undefined;
    return figures.length > 1 || (spec.type === "pie" && !squeeze(slideTitle).includes(squeeze(title))) ? title : undefined;
  });
}

/** `text` in a heading `w` wide: at full size, smaller while it needs more height than `maxH`. */
function fitted(text: string, w: number, maxH: number): { lines: string[]; pt: number; h: number } {
  for (let pt = TITLE_PT; ; pt--) {
    const lines = text.split("\n").flatMap((l) => wrapToWidth(l, w * FILL * 72, pt));
    const h = (lines.length * pt * LINE_EM) / 72 + GAP;
    if (h <= maxH || pt <= MIN_PT) return { lines, pt, h };
  }
}

/** The regions with the headings' room taken off, each titled one carrying its heading. */
export function withTitleRoom(slide: SlideIR, regions: readonly FigureRegion[]): FigureRegion[] {
  const headings = figureHeadings(slide);
  if (!headings.some(Boolean)) return [...regions];
  const inset = slide.groupKind === "beforeAfter" ? ROLE_LABEL_ROOM : 0;
  const fits = regions.map((r, i) => (headings[i] && r.ph ? fitted(headings[i], Math.max(1, r.ph.style.w - 2 * inset), r.ph.style.h * MAX_SHARE) : undefined));
  const drawn = (r: FigureRegion) => r.figure.kind === "diagram" || (r.figure.kind === "mermaid" && !!figureSpec(r.figure));
  return regions.map((r, i) => {
    if (!r.ph || !drawn(r)) return r;
    const s = r.ph.style;
    const level = (o: FigureRegion) => !!o.ph && Math.abs(o.ph.style.y - s.y) < SAME_ROW && Math.abs(o.ph.style.h - s.h) < SAME_ROW;
    const room = Math.max(0, ...regions.map((o, k) => (level(o) ? fits[k]?.h ?? 0 : 0)));
    if (room === 0) return r;
    const fit = fits[i];
    return {
      ...r,
      ph: { ...r.ph, style: { ...s, y: s.y + room, h: s.h - room } },
      ...(fit ? { title: { lines: fit.lines, pt: fit.pt, box: { x: s.x + inset, y: s.y, w: s.w - 2 * inset, h: room - GAP } } } : {}),
    };
  });
}

/** Draw one heading (shared by the SVG preview and the PPTX export). `theme` = the one its figure is painted with. */
export function paintFigureTitle(dt: DrawTarget, title: FigureTitle, theme: ThemeConfig): void {
  const color = bareTextColor(theme);
  dt.text(title.lines.map((text) => ({ text, fontSize: title.pt, fontFace: theme.fonts.heading, color, bold: true })), title.box, { align: "center", valign: "middle", tight: true });
}
