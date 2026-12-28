/**
 * diagram-node-shrink.ts — #473: how far the layout engine shrank a node-edge figure, read off the
 * SAME geometry export paints: computeLayout's NodePosition (w/h/scale), the region fit a beside-text
 * figure gets (fitTransform) and the label font the painter emits (scaledFontSize on the node's
 * resolved style). No second shrink computation (R8) — this module only OBSERVES the export path and
 * says whether the result dropped below the legible floor. Diagnostics only: nothing here changes
 * placement or output.
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import { loadDiagramYaml } from "./diagram-yaml";
import { DiagramSpecSchema, type DiagramSpec } from "./schema";
import type { SlideIR } from "./slide-schema";
import { diagramIssueText, yamlErrorText } from "./diagram-issue-text";
import { slideFigures } from "./slide-figures";
import { computeLayout } from "./layout-engine";
import { arrangedSpec, fitTransform, scaledFontSize, type FigureBox } from "./draw-target";
import { resolveNodeStyle } from "./diagram-painter";
import { nodeLabelBox, nodeTextFit, nodeTextScale } from "./diagram-node-text";
import { boxNodesOf } from "./nested-layout";
import { slideBlockDiagrams } from "./slide-diagrams";
import { computeXychartLayout } from "./diagram-xychart";
import { paintedExtent } from "./figure-painted-extent";

/**
 * The smallest label (pt) a figure may have without a warning: the visual check's limit for the text of a figure
 * (`minFigureFontPt`, scripts/visual-check). It was 7pt while labels shrank with their boxes; since they fill the
 * boxes (diagram-node-text), what is still smaller needs another arrangement.
 */
export const LEGIBLE_LABEL_PT = 8;

/** Figure types the node-edge engine lays out (everything else is a "second engine" with its own
 *  layout — sequence / timeline / … — and is out of scope here). */
const NODE_EDGE_TYPES: ReadonlySet<DiagramSpec["type"]> = new Set(["flowchart", "network", "orgchart"]);

export interface DiagramNodeShrink {
  type: DiagramSpec["type"];
  direction: DiagramSpec["direction"];
  nodeCount: number;
  /** Smallest exported node box (inches), after layout scale AND region fit. */
  minNodeW: number;
  minNodeH: number;
  /** Smallest label font (pt) the painter will emit for a labeled node. */
  minLabelPt: number;
}

export type DiagramParseResult = { ok: true; spec: DiagramSpec } | { ok: false; error: string };

/** #587: parse a slide's ```diagram YAML the way export does (loadDiagramYaml + DiagramSpecSchema), KEEPING the
 *  failure reason (`path: reason` per schema issue, or the YAML load error — diagram-issue-text) so a figure that would not
 *  render is reported, never silently skipped. The ONE parse path — parseDiagramYaml wraps it (R8). */
export function parseDiagramYamlResult(yaml: string): DiagramParseResult {
  let raw: unknown;
  try {
    raw = loadDiagramYaml(yaml);
  } catch (e) {
    return { ok: false, error: yamlErrorText(e) };
  }
  const r = DiagramSpecSchema.safeParse(raw);
  if (r.success) return { ok: true, spec: r.data };
  return { ok: false, error: r.error.issues.map((x) => diagramIssueText(x, raw)).join(" / ") };
}

/** Parse a slide's ```diagram YAML; undefined when it would not render (reason: parseDiagramYamlResult). */
export function parseDiagramYaml(yaml: string): DiagramSpec | undefined {
  const r = parseDiagramYamlResult(yaml);
  return r.ok ? r.spec : undefined;
}

/** #1093: every figure of the deck that would not render — each ```diagram (a 2nd one of a slide stops the export just
 *  the same) and each `<diagram>` of a layout block — with the bare reason. slideIndex is 0-based. */
export function brokenFigures(slides: readonly SlideIR[]): { slideIndex: number; where: string; reason: string }[] {
  return slides.flatMap((sl, slideIndex) => {
    const own = slideFigures(sl).flatMap((f) => (f.kind === "diagram" ? [{ yaml: f.yaml, where: "```diagram" }] : []));
    return [...own, ...slideBlockDiagrams(sl).map((yaml) => ({ yaml, where: "layout ブロックの <diagram>" }))].flatMap(({ yaml, where }) => {
      const r = parseDiagramYamlResult(yaml);
      return r.ok ? [] : [{ slideIndex, where, reason: r.error }];
    });
  });
}

/** #587: the same figures as the never-silent message get_deck_issues (diagram-invalid) and validate_deck share (R8). */
export const invalidDiagrams = (slides: readonly SlideIR[]): { slideIndex: number; message: string }[] =>
  brokenFigures(slides).map(({ slideIndex, where, reason }) => ({ slideIndex, message: `図（${where}）が不正なため描画されません: ${reason}（構文は get_diagram_guide）` }));

/**
 * The shrink export applies to `written`'s labeled nodes, or undefined when the smallest painted label
 * stays at/above LEGIBLE_LABEL_PT (or the figure is not node-edge / has no labeled nodes).
 * `region` = the placeholder box a beside-text figure is confined to (placeholder-filler passes the
 * resolved body placeholder's style); omit for a solo figure, which fills the slide as laid out.
 */
export function diagramNodeShrink(written: DiagramSpec, region?: FigureBox): DiagramNodeShrink | undefined {
  const s = smallestNode(written, region);
  return s && s.minLabelPt < LEGIBLE_LABEL_PT ? s : undefined;
}

/** The size (pt) of the smallest name in a box-and-line figure drawn in `region`; undefined when it has none. */
export const drawnNamePt = (spec: DiagramSpec, region?: FigureBox): number | undefined => smallestNode(spec, region)?.minLabelPt;

function smallestNode(written: DiagramSpec, region?: FigureBox): DiagramNodeShrink | undefined {
  if (!NODE_EDGE_TYPES.has(written.type)) return undefined;
  const spec = arrangedSpec(written, region);
  // Export paints an embedded figure with omitTitle → the painter's default contentTop, which is
  // computeLayout's own default — so the bare call IS the export geometry.
  const positions = computeLayout(spec);
  if (positions.length === 0) return undefined;
  const layoutScale = positions[0].scale; // what paintDiagram hands paintShape as layoutScale
  let regionScale = 1;
  if (region) {
    const bbox = {
      minX: Math.min(...positions.map((p) => p.x)),
      minY: Math.min(...positions.map((p) => p.y)),
      maxX: Math.max(...positions.map((p) => p.x + p.w)),
      maxY: Math.max(...positions.map((p) => p.y + p.h)),
    };
    regionScale = fitTransform(bbox, region).scale; // TransformedTarget multiplies boxes AND font sizes by this
  }

  const nodes = boxNodesOf(spec);
  const posById = new Map(positions.map((p) => [p.nodeId, p]));
  const textScale = nodeTextScale(nodes, positions, (n) => resolveNodeStyle(spec, n), regionScale, region?.textPt);
  let minLabelPt = Infinity;
  let minNodeW = Infinity;
  let minNodeH = Infinity;
  for (const node of nodes) {
    // start/end pseudo-states paint as a dot without a label (paintStateMarker) — nothing to read.
    if (node.shape === "start" || node.shape === "end" || !node.label.trim()) continue;
    const pos = posById.get(node.id);
    if (!pos) continue;
    const own = scaledFontSize(resolveNodeStyle(spec, node).font_size, layoutScale) * textScale;
    const pt = nodeTextFit(node, nodeLabelBox(node, pos).box, own).pt * regionScale;
    minLabelPt = Math.min(minLabelPt, pt);
    minNodeW = Math.min(minNodeW, pos.w * regionScale);
    minNodeH = Math.min(minNodeH, pos.h * regionScale);
  }
  if (!Number.isFinite(minLabelPt)) return undefined;
  return { type: spec.type, direction: spec.direction, nodeCount: spec.nodes.length, minNodeW, minNodeH, minLabelPt };
}

const SHOWN = 3;
/** What the review list says about numbers left out of a chart drawn in `region` (undefined = the full slide). */
export function unwrittenMessage(spec: DiagramSpec, region?: { w: number; h: number; textPt?: number }): string | undefined {
  const x = spec.type === "xychart" ? spec.xychart : undefined;
  if (!x?.labels) return undefined;
  const { unwritten } = computeXychartLayout(spec, 0.8, region);
  if (!unwritten.length) return undefined;
  const named = unwritten.slice(0, SHOWN).map((u) => `${x.categories[u.ci] ?? u.ci + 1}・${x.series[u.si].name || `${u.si + 1} 番目`} = ${u.text}`);
  return `積み上げ棒の薄い段の数字 ${unwritten.length} 件が、段にも棒の横にも入らず、描かれません: ${named.join(" / ")}${unwritten.length > SHOWN ? " ほか" : ""}。図の幅を広げるか、項目を減らすか、小さい系列をまとめてください`;
}

/** The `diagram-node-shrink` message for a figure too small to read where it is drawn (`region`; undefined = the full
 *  slide), of any type (#1141): the types with a layout of their own are read off what the painter draws. */
export function figureTooSmall(spec: DiagramSpec, region: FigureBox | undefined, where: "スライド" | "枠"): string | undefined {
  return [tooSmall(spec, region, where), unwrittenMessage(spec, region)].filter(Boolean).join("。") || undefined;
}

function tooSmall(spec: DiagramSpec, region: FigureBox | undefined, where: "スライド" | "枠"): string | undefined {
  const s = diagramNodeShrink(spec, region);
  if (s) return diagramNodeShrinkMessage(s, where);
  if (NODE_EDGE_TYPES.has(spec.type)) return undefined;
  const pt = paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region })?.minFontPt ?? Infinity;
  if (!(pt < LEGIBLE_LABEL_PT - 0.05)) return undefined; // the message says one decimal
  return `図（${spec.type}）は${where}に収めるため自動縮小され、いちばん小さい文字が約 ${pt.toFixed(1)}pt（可読の目安 ${LEGIBLE_LABEL_PT}pt）になります。` +
    `図だけのスライドに分ける、項目を減らす、または文字を短くすることを検討してください`;
}

/** The warn text deck-diagnostics attaches to `diagram-node-shrink`. `where` names the fit target. */
export function diagramNodeShrinkMessage(s: DiagramNodeShrink, where: "スライド" | "枠"): string {
  const flip = s.direction === "LR" || s.direction === "RL" ? "TB" : "LR";
  return (
    `図（${s.type}・${s.nodeCount} ノード・${s.direction}）は${where}に収めるため自動縮小され、` +
    `ノードが約 ${s.minNodeW.toFixed(2)}×${s.minNodeH.toFixed(2)}in（ラベル約 ${s.minLabelPt.toFixed(1)}pt、可読の目安 ${LEGIBLE_LABEL_PT}pt）まで縮みます。` +
    `階層ごとにスライドを分割する、direction を ${flip} に変える、\`\`\`mermaid mindmap にする、または表にすることを検討してください`
  );
}
