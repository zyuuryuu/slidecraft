/**
 * figure-mark-edit.ts — #989: the slide form's edits of a figure's red circles / boxes (`marks`). A label is stored
 * as the `<!-- mark: … -->` line can hold it, and a figure left without marks has no `marks` field, so the
 * slide equals what its Markdown reads back as. Pure (R2).
 */
import type { FigureBlock, FigureMark, SlideIR } from "./slide-schema";
import { quote } from "./figure-marks";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { diagramNodeBoxes } from "./diagram-painter";
import { mermaidToDiagramSpec } from "./mermaid-to-diagram";
import { slideFigures } from "./slide-figures";
import { updateFigure } from "./slide-figure-edit";

/** `block` with exactly these marks. */
export function withMarks<T extends { marks?: FigureMark[] }>(block: T, marks: readonly FigureMark[]): T {
  const out = { ...block };
  if (marks.length > 0) out.marks = [...marks];
  else delete out.marks;
  return out;
}

/** `slide` with the marks of its `figure`-th body visual replaced (undefined = the backmost image). */
export function setFigureMarks(slide: SlideIR, figure: number | undefined, marks: readonly FigureMark[]): SlideIR {
  if (figure === undefined) return slide.image ? { ...slide, image: withMarks(slide.image, marks) } : slide;
  const f = slideFigures(slide)[figure];
  return !f || f.kind === "code" ? slide : updateFigure(slide, figure, withMarks(f, marks));
}

/** `mark` with this label (blank = none). */
export function withLabel(mark: FigureMark, label: string): FigureMark {
  const text = quote(label.replace(/\s*[\r\n]+\s*/g, " ")).trim();
  const out = { ...mark };
  if (text) out.label = text;
  else delete out.label;
  return out;
}

/** The boxes of a diagram a mark can point at (id + shown name), in drawing order. Empty for a diagram drawn as
 *  an image or without boxes (pie, gantt, sequence …). */
export function markableNodes(f: FigureBlock): { id: string; label: string }[] {
  const spec = f.kind === "diagram" ? parseDiagramYaml(f.yaml) : f.kind === "mermaid" ? mermaidToDiagramSpec(f.mermaid) : null;
  if (!spec) return [];
  const names = new Map([...spec.nodes, ...spec.groups].map((n) => [n.id, n.label]));
  return [...(diagramNodeBoxes(spec, { omitTitle: true })?.keys() ?? [])]
    .filter((id) => !/[\s"]/.test(id)) // `node=` cannot name it
    .map((id) => ({ id, label: names.get(id)?.replace(/\s*\n\s*/g, " ") || id }));
}

/** A mark's place in percent of its figure. */
export interface PercentBox { x: number; y: number; w: number; h: number }

/** A new mark on an image: the middle of the picture. */
export const NEW_MARK_BOX: PercentBox = { x: 35, y: 35, w: 30, h: 30 };
const MIN_PCT = 2;
const round = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/** `box` dragged by (dx, dy) percent: the whole mark, or its bottom-right corner. Stays inside the image. */
export function dragMark(mode: "move" | "resize", box: PercentBox, dx: number, dy: number): PercentBox {
  return mode === "move"
    ? { ...box, x: round(clamp(box.x + dx, 0, 100 - box.w)), y: round(clamp(box.y + dy, 0, 100 - box.h)) }
    : { ...box, w: round(clamp(box.w + dx, MIN_PCT, 100 - box.x)), h: round(clamp(box.h + dy, MIN_PCT, 100 - box.y)) };
}
