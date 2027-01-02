/**
 * mermaid-to-diagram.ts — Convert Mermaid graph syntax to DiagramSpec YAML.
 *
 * Supports: graph TD/LR/TB/BT with node definitions, edges and subgraphs (one statement: mermaid-flow-line).
 * Colours, widths and dashes are read too (mermaid-flow-style); click handlers are ignored. A flowchart with anything else in it returns null: the caller then has
 * Mermaid draw it, so no box or line is lost (#1136).
 */

import { diagramIssueText } from "./diagram-issue-text";
import { loadDiagramYaml, parseDiagramJsonText } from "./diagram-yaml";
import { mapStrings } from "./map-strings";
import { DiagramSpecSchema, validateDiagramSpec, type DiagramSpec, type EdgeStyle } from "./schema";
import { parseMermaidClassDiagram, parseMermaidSequence, parseMermaidER, parseMermaidTimeline, parseMermaidQuadrant, parseMermaidPie, parseMermaidMindmap } from "./mermaid-uml-parser";
import { parseMermaidState } from "./mermaid-state";
import { parseMermaidGantt } from "./diagram-gantt";
import { parseMermaidJourney } from "./diagram-journey";
import { parseMermaidXychart } from "./xychart-mermaid";
import { flowStatements, isFlowStyling, parseFlowStatement, parseSubgraph, type ParsedEdge, type ParsedNode } from "./mermaid-flow-line";
import { FlowStyles, THICK_LINE } from "./mermaid-flow-style";

export type DiagramFormat = "yaml" | "json" | "mermaid";

/**
 * Validate diagram source text and return a human-readable error, or null if
 * it's valid (or a format we don't statically check, like mermaid). Lets the
 * editor show *why* a diagram failed instead of silently rendering nothing.
 */
export function validateDiagramSource(text: string, format: DiagramFormat): string | null {
  if (format === "mermaid" || !text.trim()) return null;

  let data: unknown;
  try {
    data = format === "json" ? parseDiagramJsonText(text) : loadDiagramYaml(text);
  } catch (e) {
    return `Parse error: ${e instanceof Error ? e.message : String(e)}`;
  }

  // Reject an object carrying UNKNOWN top-level keys — a prose preamble ("はい、こちらが図です:") parses
  // into a stray key, so Zod (which strips unknowns) would otherwise accept prose-contaminated YAML as a
  // valid diagram. The allowed set is derived from the schema itself, so it can't drift.
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const allowed = new Set(Object.keys(DiagramSpecSchema.shape));
    const unknown = Object.keys(data as Record<string, unknown>).filter((k) => !allowed.has(k));
    if (unknown.length > 0) return `想定外のキー: ${unknown.slice(0, 3).join(", ")}（説明文の混入の可能性）`;
  }

  const result = DiagramSpecSchema.safeParse(data);
  if (!result.success) {
    return result.error.issues.slice(0, 3).map((i) => diagramIssueText(i, data)).join(" / "); // #1093: the review list's words
  }

  const errors = validateDiagramSpec(result.data);
  if (errors.length > 0) {
    return errors.slice(0, 3).map((e) => e.message).join("; ");
  }
  return null;
}

// ── Main converter ──

interface ParsedGroup {
  id: string;
  label: string;
  parent?: string;
  nodeIds: string[];
}

/** Mermaid's `<br/>` in any text is a line break, not letters to draw (#1136). */
const withBreaks = (spec: DiagramSpec | null) => spec && mapStrings(spec, (t) => t.replace(/\s*<br\s*\/?>\s*/gi, "\n"));

/** Public entry: strip optional Mermaid frontmatter (`---\ntitle: …\n---`), capture the
 *  title, parse the body, then inject the title (graph-family diagrams have no native
 *  title slot, so it's carried in frontmatter — see diagramSpecToMermaid). */
export function mermaidToDiagramSpec(mermaidSyntax: string): DiagramSpec | null {
  const trimmed = mermaidSyntax.trim();
  const fm = trimmed.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (!fm) return withBreaks(mermaidBodyToSpec(trimmed));
  const tm = fm[1].match(/^\s*title:\s*(.+?)\s*$/m);
  let title: string | undefined;
  if (tm) {
    try { title = JSON.parse(tm[1].trim()); } catch { title = tm[1].trim().replace(/^["']|["']$/g, ""); }
  }
  const spec = withBreaks(mermaidBodyToSpec(trimmed.slice(fm[0].length)));
  if (spec && title && !spec.title) spec.title = title;
  return spec;
}

/** A line's own look (`-.->`, `==>`, `---`), then what linkStyle says of it. */
function lineStyle(e: ParsedEdge, set: Partial<EdgeStyle> | undefined): { style?: Partial<EdgeStyle> } {
  const style = { ...(e.dash ? { dash: true } : {}), ...(e.thick ? { width: THICK_LINE } : {}), ...(e.endMarker === "none" ? { arrow: false } : {}), ...set };
  return Object.keys(style).length ? { style } : {};
}

function mermaidBodyToSpec(mermaidSyntax: string): DiagramSpec | null {
  const lines = mermaidSyntax.trim().split("\n").map(l => l.trim());
  if (lines.length === 0) return null;

  if (/^classDiagram\b/i.test(lines[0])) return parseMermaidClassDiagram(lines);
  if (/^sequenceDiagram\b/i.test(lines[0])) return parseMermaidSequence(lines);
  if (/^stateDiagram(-v2)?\b/i.test(lines[0])) return parseMermaidState(lines);
  if (/^erDiagram\b/i.test(lines[0])) return parseMermaidER(lines);
  if (/^timeline\b/i.test(lines[0])) return parseMermaidTimeline(lines);
  if (/^quadrantChart\b/i.test(lines[0])) return parseMermaidQuadrant(lines);
  if (/^pie\b/i.test(lines[0])) return parseMermaidPie(lines);
  if (/^gantt\b/i.test(lines[0])) return parseMermaidGantt(lines);
  if (/^journey\b/i.test(lines[0])) return parseMermaidJourney(lines);
  if (/^xychart(-beta)?\b/i.test(lines[0])) return parseMermaidXychart(lines);
  if (/^mindmap\b/i.test(lines[0])) return parseMermaidMindmap(mermaidSyntax.split("\n")); // RAW lines (indentation = hierarchy)

  // Parse direction from first line: graph TD, graph LR, etc.
  const headerMatch = lines[0].match(/^(?:graph|flowchart)\s+(TD|TB|LR|RL|BT)/i);
  if (!headerMatch) return null;

  const dirMap: Record<string, string> = { TD: "TB", TB: "TB", LR: "LR", RL: "RL", BT: "BT" };
  const direction = dirMap[headerMatch[1].toUpperCase()] || "TB";

  const allNodes = new Map<string, ParsedNode>();
  const allEdges: ParsedEdge[] = [];
  const groups: ParsedGroup[] = [];

  // Track current subgraph context
  const groupStack: ParsedGroup[] = [];
  // Track which group each node belongs to
  const nodeToGroup = new Map<string, string>();
  const styles = new FlowStyles();

  function addNode(node: ParsedNode) {
    if (node.className) styles.addClass(node.id, node.className);
    const known = allNodes.get(node.id);
    if (!known || (known.bare && !node.bare)) allNodes.set(node.id, node); // `A --> B`, then `B["名前"]` names it
    // Assign to current group if inside a subgraph
    if (groupStack.length > 0 && !nodeToGroup.has(node.id)) {
      const currentGroup = groupStack[groupStack.length - 1];
      currentGroup.nodeIds.push(node.id);
      nodeToGroup.set(node.id, currentGroup.id);
    }
  }

  const [header, ...inline] = flowStatements(lines[0]);
  if (header !== headerMatch[0]) return null;
  for (const statement of [...inline, ...lines.slice(1).flatMap((l) => (isFlowStyling(l) ? [l] : flowStatements(l)))]) {
    if (isFlowStyling(statement)) {
      styles.read(statement);
      continue;
    }
    const sub = parseSubgraph(statement);
    if (sub) {
      const group: ParsedGroup = { ...sub, ...(groupStack.length > 0 ? { parent: groupStack[groupStack.length - 1].id } : {}), nodeIds: [] };
      groupStack.push(group);
      groups.push(group);
      continue;
    }
    if (statement === "end") {
      groupStack.pop();
      continue;
    }
    const read = parseFlowStatement(statement);
    if (!read) return null;
    read.nodes.forEach(addNode);
    allEdges.push(...read.edges);
  }

  if (allNodes.size === 0) return null;

  // A line may end at a subgraph: its node is then the frame itself (nested-layout) and stands where the frame does.
  for (const g of groups) {
    if (g.parent) nodeToGroup.set(g.id, g.parent);
    else nodeToGroup.delete(g.id);
  }

  const raw = {
    type: "flowchart",
    direction,
    title: "",
    nodes: [...allNodes.values()].map(n => ({
      id: n.id,
      label: n.label,
      shape: n.shape,
      ...(nodeToGroup.has(n.id) ? { group: nodeToGroup.get(n.id) } : {}),
      ...(styles.node(n.id) ? { style: styles.node(n.id) } : {}),
    })),
    edges: allEdges.map((e, i) => ({
      from: e.from,
      to: e.to,
      ...(e.label ? { label: e.label } : {}),
      ...lineStyle(e, styles.line(i)),
    })),
    groups: groups.map(g => ({
      id: g.id,
      label: g.label,
      ...(g.parent ? { parent: g.parent } : {}),
      ...(styles.group(g.id) ? { style: styles.group(g.id) } : {}),
    })),
  };

  const result = DiagramSpecSchema.safeParse(raw);
  return result.success ? result.data : null;
}

// ── Serializers (DiagramSpec → text): split out for R1, re-exported here ──
export { diagramSpecToMermaid, dumpDiagramLikeSource, diagramSpecToYaml, canSerializeToMermaid } from "./diagram-serialize";
