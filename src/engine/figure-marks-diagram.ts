/**
 * figure-marks-diagram.ts — #858: where a `node=id` mark goes on a diagram — on that node as the diagram is
 * DRAWN. The node boxes come from diagram-painter.diagramNodeBoxes, the same layout + region fit that
 * paintDiagram paints with (R8), with the same options the export and the preview pass (omitTitle, the
 * placeholder region, or none for a solo full-slide diagram). A ```mermaid block counts when it converts to
 * a native diagram (mermaidToDiagramSpec) — the form both outputs draw; a rasterized one has no nodes.
 * Pure (R2).
 */
import type { Box } from "./draw-target";
import type { DiagramBlock, MermaidBlock } from "./slide-schema";
import type { DiagramSpec } from "./schema";
import { diagramNodeBoxes } from "./diagram-painter";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { mermaidToDiagramSpec } from "./mermaid-to-diagram";
import type { MarkResolver } from "./figure-marks-layout";

const NODE_PAD = 0.06; // a rect sits just outside the node's outline (inches)
const CIRCLE_GROW = 1.3; // an ellipse around a node box: large enough to clear its corners mostly

export interface DiagramMarkPlacement { resolve: MarkResolver; figure: Box; obstacles: Box[] }

/** The resolver for marks on a diagram drawn in `region` (undefined = solo, full slide), or a reason when
 *  this figure has no nodes to point at. Percent marks are measured against the nodes' bounding box. */
export function diagramResolver(f: (DiagramBlock & { kind: "diagram" }) | (MermaidBlock & { kind: "mermaid" }), region: Box | undefined): DiagramMarkPlacement | { missing: string } {
  const spec: DiagramSpec | undefined | null = f.kind === "diagram" ? parseDiagramYaml(f.yaml) : mermaidToDiagramSpec(f.mermaid);
  if (!spec) return { missing: f.kind === "diagram" ? "図の YAML を読めません" : "この Mermaid 図は画像として描かれるため、ノードを指せません" };
  const boxes = diagramNodeBoxes(spec, { omitTitle: true, region });
  if (!boxes || boxes.size === 0) return { missing: `この種類の図（${spec.type}）は node= で指せません` };
  const all = [...boxes.values()];
  const x = Math.min(...all.map((b) => b.x));
  const y = Math.min(...all.map((b) => b.y));
  const figure = { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y };
  const resolve: MarkResolver = (mark) => {
    if (mark.cell || mark.text !== undefined) return { missing: "図には cell= は使えません。node=ノードid で指してください" };
    if (mark.node === undefined) {
      const { x: px = 0, y: py = 0, w: pw = 0, h: ph = 0 } = mark;
      return { x: figure.x + (px / 100) * figure.w, y: figure.y + (py / 100) * figure.h, w: (pw / 100) * figure.w, h: (ph / 100) * figure.h };
    }
    const b = boxes.get(mark.node);
    if (!b) return { missing: `ノード「${mark.node}」がありません（ある id: ${[...boxes.keys()].slice(0, 8).join(", ")}${boxes.size > 8 ? " …" : ""}）` };
    if (mark.shape === "rect") return { x: b.x - NODE_PAD, y: b.y - NODE_PAD, w: b.w + 2 * NODE_PAD, h: b.h + 2 * NODE_PAD };
    const w = b.w * CIRCLE_GROW + 2 * NODE_PAD;
    const h = b.h * CIRCLE_GROW + 2 * NODE_PAD;
    return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
  };
  return { resolve, figure, obstacles: all };
}
