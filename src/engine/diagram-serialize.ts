/**
 * diagram-serialize.ts — DiagramSpec → text serializers.
 *
 * Split out of mermaid-to-diagram.ts to keep that file within the 400-line rule
 * (R1). Pure logic (R2): no DOM / Tauri.
 *   - diagramSpecToMermaid: reverse conversion to Mermaid graph syntax.
 *   - dumpDiagramLikeSource: re-serialize in the SAME format as the source.
 *   - diagramSpecToYaml: hand-rolled clean YAML (preserves class/sequence fields).
 */

import * as yaml from "js-yaml";
import type { DiagramSpec } from "./schema";
import { mapStrings } from "./map-strings";
import { plainOrQuoted, quoted } from "./yaml-scalar";
import { ganttSpecToMermaid } from "./diagram-gantt";
import { journeySpecToMermaid } from "./diagram-journey";
import { isPlainXychart, xychartSpecToMermaid } from "./xychart-mermaid";
import { sequenceSpecToMermaid } from "./diagram-sequence";
import { boxNodesOf } from "./nested-layout";
import { canWriteState, stateSpecToMermaid } from "./mermaid-state";
import { xychartYaml } from "./xychart-yaml";
import { isBubbleQuadrant } from "./quadrant-data";
import { flowLink, flowStyleLines } from "./mermaid-flow-style";
import { styleYaml } from "./diagram-style-yaml";

/** Settings of a chart that are written, one line each. */
const settingLines = (set: object): string =>
  Object.entries(set).filter(([, v]) => v !== undefined).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}\n`).join("");

// ── DiagramSpec → Mermaid (reverse) ──

/**
 * Whether diagramSpecToMermaid can FAITHFULLY round-trip this spec (serialize →
 * parse with no data loss). The editor uses this to gate its MERMAID toggle so a
 * round-trip can never silently corrupt the diagram.
 *   - sequence: faithful (sequenceDiagram covers participants/messages/fragments/
 *     dividers/activations/async/notes).
 *   - class diagram (class shapes / UML relations): faithful only when nothing
 *     would be dropped — classDiagram uses the class name as id+label and carries
 *     no node styles/groups.
 *   - plain flowchart: allowed (lossy for lanes, but never type-breaking).
 */
export function canSerializeToMermaid(spec: DiagramSpec): boolean {
  // kpi / radar / scatter have NO Mermaid form — diagramSpecToMermaid would emit an empty
  // "graph TD" stub and silently destroy the spec (unrecoverable). Block the toggle.
  if (spec.type === "kpi" || spec.type === "radar" || spec.type === "scatter") return false;
  // Mermaid has no node-icon concept — a round-trip would silently strip every icon.
  if (spec.nodes.some((n) => n.icon)) return false;
  if (spec.type === "sequence") return true;
  if (spec.type === "timeline") return !spec.nodes.some((n) => n.sublabel); // periods/events/sections/title round-trip; a description has no Mermaid form
  if (spec.type === "quadrant") return !spec.quadrant || !(isBubbleQuadrant(spec.quadrant) || spec.quadrant.sizeLabel || spec.quadrant.highlight || spec.quadrant.colors); // axis/quadrant labels + points all round-trip
  if (spec.type === "pie") return !spec.pie; // slices (label + value) + title round-trip; a doughnut has no Mermaid form
  if (spec.type === "gantt") return !spec.gantt?.style && !spec.gantt?.yearStart && !spec.gantt?.colors && !spec.gantt?.phases; // tasks (offsets) round-trip via explicit dates
  if (spec.type === "journey") return true; // steps (name/score/actors/section) round-trip
  if (spec.type === "xychart") return !spec.xychart || isPlainXychart(spec.xychart); // categories + series (bar/line) round-trip
  // state diagram (has start/end pseudo-states) — faithful (custom labels via
  // `state "x" as id`); only block when node styles / lanes / plain groups would be lost.
  if (spec.nodes.some((n) => n.shape === "start" || n.shape === "end")) {
    return canWriteState(spec);
  }
  // ER diagram (entity boxes / crow's-foot cardinality) — faithful.
  if (spec.nodes.some((n) => n.shape === "entity") || spec.edges.some((e) => e.srcCard || e.tgtCard)) {
    return spec.groups.length === 0 && spec.lanes.length === 0;
  }
  const isClass = spec.nodes.some((n) => n.shape === "class") || spec.edges.some((e) => !!e.relation);
  if (isClass) {
    return (
      spec.groups.length === 0 &&
      spec.lanes.length === 0 &&
      spec.nodes.every((n) => n.label === n.id && !n.style && !n.sublabel)
    );
  }
  return true;
}

function nodeToMermaid(id: string, label: string, shape?: string): string {
  const safeLabel = label.replace(/"/g, "'").replace(/\n/g, "<br>");
  switch (shape) {
    case "diamond":
      return `${id}{"${safeLabel}"}`;
    case "hexagon":
      return `${id}{{"${safeLabel}"}}`;
    case "rounded_rect":
      return `${id}("${safeLabel}")`;
    case "circle":
    case "oval":
      return `${id}(("${safeLabel}"))`;
    case "stadium":
      return `${id}(["${safeLabel}"])`;
    case "subroutine":
      return `${id}[["${safeLabel}"]]`;
    case "parallelogram":
      return `${id}[/"${safeLabel}"/]`;
    case "cylinder":
      return `${id}[("${safeLabel}")]`;
    default:
      return `${id}["${safeLabel}"]`;
  }
}

// ── Class → Mermaid (classDiagram) ──

/** UML relation → Mermaid class operator (parent/`from` written first). */
function relationToClassOp(relation: string | undefined): string {
  switch (relation) {
    case "inheritance": return "<|--";
    case "realization": return "<|..";
    case "composition": return "*--";
    case "aggregation": return "o--";
    case "dependency": return "..>";
    default: return "-->"; // association
  }
}

function classSpecToMermaid(spec: DiagramSpec): string {
  let s = "classDiagram\n";
  for (const n of spec.nodes) {
    const members = [...(n.attributes ?? []), ...(n.methods ?? [])];
    if (members.length) {
      s += `  class ${n.id} {\n`;
      for (const m of members) s += `    ${m}\n`;
      s += `  }\n`;
    } else {
      s += `  class ${n.id}\n`;
    }
  }
  for (const e of spec.edges) {
    s += `  ${e.from} ${relationToClassOp(e.relation)} ${e.to}${e.label ? ` : ${e.label}` : ""}\n`;
  }
  return s;
}

// ── ER → Mermaid (erDiagram) ──

// Cardinality → crow's-foot symbol (left token mirrored, right token normal).
const ER_LEFT_SYM: Record<string, string> = { one: "||", zero_one: "|o", zero_many: "}o", one_many: "}|" };
const ER_RIGHT_SYM: Record<string, string> = { one: "||", zero_one: "o|", zero_many: "o{", one_many: "|{" };

function erSpecToMermaid(spec: DiagramSpec): string {
  let s = "erDiagram\n";
  for (const e of spec.edges) {
    const lc = ER_LEFT_SYM[e.srcCard ?? "one"];
    const rc = ER_RIGHT_SYM[e.tgtCard ?? "one"];
    const conn = e.style?.dash ? ".." : "--";
    s += `  ${e.from} ${lc}${conn}${rc} ${e.to}${e.label ? ` : ${e.label}` : ""}\n`;
  }
  for (const n of spec.nodes) {
    if (n.attributes?.length) {
      s += `  ${n.id} {\n`;
      for (const a of n.attributes) s += `    ${a}\n`;
      s += `  }\n`;
    }
  }
  return s;
}

// ── Timeline → Mermaid (timeline) ──

function timelineSpecToMermaid(spec: DiagramSpec): string {
  let s = "timeline\n";
  if (spec.title) s += `  title ${spec.title}\n`;
  const nameOf = new Map(spec.groups.map((g) => [g.id, g.label]));
  let section: string | undefined;
  for (const n of spec.nodes) {
    if (n.group !== section) {
      section = n.group;
      if (section) s += `  section ${nameOf.get(section) || section}\n`;
    }
    s += `  ${n.label} : ${(n.attributes ?? []).join(" : ")}\n`;
  }
  return s;
}

// ── Quadrant → Mermaid (quadrantChart) ──

function quadrantSpecToMermaid(spec: DiagramSpec): string {
  const q = spec.quadrant;
  let s = "quadrantChart\n";
  if (spec.title) s += `  title ${spec.title}\n`;
  if (q?.xLow || q?.xHigh) s += `  x-axis ${q.xLow} --> ${q.xHigh}\n`;
  if (q?.yLow || q?.yHigh) s += `  y-axis ${q.yLow} --> ${q.yHigh}\n`;
  if (q?.q1) s += `  quadrant-1 ${q.q1}\n`;
  if (q?.q2) s += `  quadrant-2 ${q.q2}\n`;
  if (q?.q3) s += `  quadrant-3 ${q.q3}\n`;
  if (q?.q4) s += `  quadrant-4 ${q.q4}\n`;
  for (const p of q?.points ?? []) s += `  ${p.label}: [${p.x}, ${p.y}]\n`;
  return s;
}

// ── Pie → Mermaid (pie) ──

function pieSpecToMermaid(spec: DiagramSpec): string {
  let s = "pie";
  if (spec.title) s += ` title ${spec.title}`;
  s += "\n";
  for (const n of spec.nodes) s += `  "${n.label}" : ${n.value ?? 0}\n`;
  return s;
}

export function diagramSpecToMermaid(source: DiagramSpec): string {
  const spec = mapStrings(source, (t) => t.replace(/\n/g, "<br>")); // a line break in a text would end the statement
  // Dispatch by diagram kind so sequence/timeline/quadrant/pie/gantt/state/ER/
  // class round-trip faithfully (the parser already reads each dialect back).
  if (spec.type === "gantt") return ganttSpecToMermaid(spec);
  if (spec.type === "journey") return journeySpecToMermaid(spec);
  if (spec.type === "xychart") return xychartSpecToMermaid(spec);
  if (spec.type === "pie") return pieSpecToMermaid(spec);
  if (spec.type === "quadrant") return quadrantSpecToMermaid(spec);
  if (spec.type === "timeline") return timelineSpecToMermaid(spec);
  // graph-family (flowchart / sequence / state / ER / class) has NO native title slot —
  // carry spec.title as Mermaid frontmatter so YAML→Mermaid→YAML keeps it (the chart
  // types above already emit their title natively, so they're not wrapped).
  const fm = (s: string) => (spec.title ? `---\ntitle: ${JSON.stringify(spec.title)}\n---\n${s}` : s);
  if (spec.type === "sequence") return fm(sequenceSpecToMermaid(spec));
  if (spec.nodes.some((n) => n.shape === "start" || n.shape === "end")) return fm(stateSpecToMermaid(spec));
  if (spec.nodes.some((n) => n.shape === "entity") || spec.edges.some((e) => e.srcCard || e.tgtCard)) {
    return fm(erSpecToMermaid(spec));
  }
  if (spec.nodes.some((n) => n.shape === "class") || spec.edges.some((e) => !!e.relation)) {
    return fm(classSpecToMermaid(spec));
  }
  const dir = spec.direction === "TB" ? "TD" : spec.direction;
  let mmd = `graph ${dir}\n`;

  const boxes = boxNodesOf(spec); // a frame is written as its subgraph alone
  const holds = (id: string): boolean => boxes.some((n) => n.group === id) || spec.groups.some((g) => g.parent === id && holds(g.id));
  const known = new Set(spec.groups.map((g) => g.id));
  const write = (group: string | undefined, pad: string): void => {
    for (const node of boxes) if (node.group === group) mmd += `${pad}${nodeToMermaid(node.id, node.label, node.shape)}\n`;
    for (const g of spec.groups) {
      if ((known.has(g.parent ?? "") ? g.parent : undefined) !== group || !holds(g.id)) continue;
      mmd += `${pad}subgraph ${g.id}["${g.label}"]\n`;
      write(g.id, `${pad}  `);
      mmd += `${pad}end\n`;
    }
  };
  write(undefined, "  ");

  // Edges
  for (const edge of spec.edges) {
    const label = edge.label ? `|${edge.label}|` : "";
    mmd += `  ${edge.from} ${flowLink(edge.style)}${label} ${edge.to}\n`;
  }
  for (const line of flowStyleLines(spec)) mmd += `  ${line}\n`;

  return fm(mmd);
}

// ── DiagramSpec → YAML string ──

/**
 * Re-serialize a (loaded + modified) diagram object in the SAME format as its
 * source text — JSON stays JSON, YAML stays YAML. Drag/resize and design edits
 * must not silently flip a JSON diagram to YAML (which breaks the JSON editor view).
 */
export function dumpDiagramLikeSource(obj: unknown, source: string): string {
  const t = source.trim();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      JSON.parse(t);
      return JSON.stringify(obj, null, 2);
    } catch {
      /* not actually JSON → fall through to YAML */
    }
  }
  return yaml.dump(obj, { lineWidth: 1000 });
}

export function diagramSpecToYaml(spec: DiagramSpec): string {
  const q = quoted;
  let yaml = `type: ${spec.type}\n`;
  yaml += `direction: ${spec.direction}\n`;
  if (spec.title) yaml += `title: ${plainOrQuoted(spec.title)}\n`;
  for (const [i, [name, style]] of Object.entries(spec.classDefs ?? {}).entries()) yaml += `${i ? "" : "\nclassDefs:\n"}  ${plainOrQuoted(name)}: ${JSON.stringify(style)}\n`;
  yaml += spec.nodes?.length ? `\nnodes:\n` : `\nnodes: []\n`; // empty block would parse as YAML null
  for (const node of spec.nodes ?? []) {
    yaml += `  - id: ${plainOrQuoted(node.id)}\n`;
    yaml += `    label: ${q(node.label)}\n`; // quote: an empty label (start/end dots) would otherwise be YAML null
    if (node.shape && node.shape !== "rect") yaml += `    shape: ${node.shape}\n`;
    if (node.class) yaml += `    class: ${plainOrQuoted(node.class)}\n`;
    yaml += styleYaml("node", node.style, "    ");
    if (node.group) yaml += `    group: ${q(node.group)}\n`; // timeline sections (+ flowchart subgraph membership)
    if (node.value !== undefined) yaml += `    value: ${node.value}\n`; // pie slice / chart value
    if (node.attributes?.length) yaml += `    attributes:\n${node.attributes.map((a) => `      - ${q(a)}`).join("\n")}\n`;
    if (node.methods?.length) yaml += `    methods:\n${node.methods.map((m) => `      - ${q(m)}`).join("\n")}\n`;
    if (node.override) {
      const ov = (["x", "y", "w", "h"] as const).filter((k) => node.override![k] !== undefined);
      if (ov.length) yaml += `    override:\n${ov.map((k) => `      ${k}: ${node.override![k]}`).join("\n")}\n`;
    }
  }
  if (spec.groups?.length) {
    // declared so node.group references resolve (timeline sections / subgraphs)
    yaml += `\ngroups:\n`;
    for (const g of spec.groups) {
      yaml += `  - id: ${q(g.id)}\n    label: ${q(g.label)}\n`;
      if (g.parent !== undefined) yaml += `    parent: ${q(g.parent)}\n`;
      if (g.style) yaml += `    style: ${JSON.stringify(g.style)}\n`;
    }
  }
  yaml += spec.edges?.length ? `\nedges:\n` : `\nedges: []\n`; // empty block would parse as YAML null
  for (const edge of spec.edges ?? []) {
    yaml += `  - from: ${plainOrQuoted(edge.from)}\n`;
    yaml += `    to: ${plainOrQuoted(edge.to)}\n`;
    if (edge.label) yaml += `    label: ${q(edge.label)}\n`;
    if (edge.relation) yaml += `    relation: ${edge.relation}\n`;
    if (edge.srcCard) yaml += `    srcCard: ${edge.srcCard}\n`;
    if (edge.tgtCard) yaml += `    tgtCard: ${edge.tgtCard}\n`;
    yaml += styleYaml("edge", edge.style, "    ");
  }
  if (spec.fragments?.length) {
    yaml += `\nfragments:\n`;
    for (const f of spec.fragments) {
      yaml += `  - kind: ${f.kind}\n    label: ${q(f.label)}\n    from: ${f.from}\n    to: ${f.to}\n`;
      if (f.dividers?.length) {
        yaml += `    dividers:\n`;
        for (const d of f.dividers) yaml += `      - at: ${d.at}\n        label: ${q(d.label)}\n`;
      }
    }
  }
  if (spec.activations?.length) {
    yaml += `\nactivations:\n`;
    for (const a of spec.activations) {
      yaml += `  - participant: ${plainOrQuoted(a.participant)}\n    from: ${a.from}\n    to: ${a.to}\n`;
    }
  }
  if (spec.notes?.length) {
    yaml += `\nnotes:\n`;
    for (const nt of spec.notes) {
      yaml += `  - text: ${q(nt.text)}\n    placement: ${nt.placement}\n    participants: ${JSON.stringify(nt.participants)}\n    at: ${nt.at}\n`;
    }
  }
  if (spec.quadrant) {
    const qd = spec.quadrant;
    yaml += `\nquadrant:\n`;
    yaml += `  xLow: ${q(qd.xLow)}\n  xHigh: ${q(qd.xHigh)}\n  yLow: ${q(qd.yLow)}\n  yHigh: ${q(qd.yHigh)}\n`;
    yaml += `  q1: ${q(qd.q1)}\n  q2: ${q(qd.q2)}\n  q3: ${q(qd.q3)}\n  q4: ${q(qd.q4)}\n`;
    yaml += settingLines({ sizeLabel: qd.sizeLabel, highlight: qd.highlight, colors: qd.colors });
    yaml += qd.points?.length ? `  points:\n` : `  points: []\n`;
    for (const p of qd.points ?? []) yaml += `    - label: ${q(p.label)}\n      x: ${p.x}\n      y: ${p.y}\n${p.size === undefined ? "" : `      size: ${p.size}\n`}`;
  }
  if (spec.gantt) {
    const gt = spec.gantt;
    yaml += `\ngantt:\n  startDate: ${q(gt.startDate)}\n${gt.style ? `  style: ${gt.style}\n` : ""}${gt.yearStart ? `  yearStart: ${gt.yearStart}\n` : ""}`;
    yaml += settingLines({ colors: gt.colors, phases: gt.phases });
    yaml += gt.tasks?.length ? `  tasks:\n` : `  tasks: []\n`;
    for (const t of gt.tasks ?? []) {
      yaml += `    - name: ${q(t.name)}\n      section: ${q(t.section)}\n      start: ${t.start}\n      end: ${t.end}\n      status: ${q(t.status)}\n`;
    }
  }
  if (spec.xychart) yaml += xychartYaml(spec.xychart);
  if (spec.pie) {
    const { style, center, highlight, colors } = spec.pie;
    yaml += style || center || highlight || colors ? `\npie:\n` : `\npie: {}\n`;
    yaml += `${style ? `  style: ${style}\n` : ""}${center ? `  center: ${JSON.stringify(center)}\n` : ""}${highlight ? `  highlight: ${JSON.stringify(highlight)}\n` : ""}${colors ? `  colors: ${JSON.stringify(colors)}\n` : ""}`;
  }
  if (spec.scatter) {
    const { series, ...set } = spec.scatter;
    yaml += `\nscatter:\n${settingLines(set)}`;
    yaml += series.length ? `  series:\n` : `  series: []\n`;
    for (const s of series) yaml += `    - name: ${q(s.name)}\n      points:${s.points.length ? s.points.map((p) => `\n        - ${JSON.stringify(p)}`).join("") : " []"}\n`;
  }
  if (spec.radar) {
    const rd = spec.radar;
    yaml += `\nradar:\n  max: ${rd.max}\n  axes: ${JSON.stringify(rd.axes)}\n`;
    yaml += rd.series?.length ? `  series:\n` : `  series: []\n`;
    for (const s of rd.series ?? []) yaml += `    - name: ${q(s.name)}\n      values: ${JSON.stringify(s.values)}\n`;
  }
  if (spec.kpi) {
    yaml += spec.kpi.cards?.length ? `\nkpi:\n  cards:\n` : `\nkpi:\n  cards: []\n`;
    for (const c of spec.kpi.cards ?? []) yaml += `    - value: ${q(c.value)}\n      label: ${q(c.label)}\n      delta: ${q(c.delta)}\n      trend: ${q(c.trend)}\n`;
  }
  return yaml;
}
