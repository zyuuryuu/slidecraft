/**
 * mermaid-to-diagram.ts — Convert Mermaid graph syntax to DiagramSpec YAML.
 *
 * Supports: graph TD/LR/TB/BT with node definitions and edges.
 * Limitations: subgraphs, styling, click handlers not supported.
 */

import { diagramIssueText } from "./diagram-issue-text";
import { loadDiagramYaml, parseDiagramJsonText } from "./diagram-yaml";
import { DiagramSpecSchema, validateDiagramSpec, type DiagramSpec } from "./schema";
import { parseMermaidClassDiagram, parseMermaidSequence, parseMermaidER, parseMermaidTimeline, parseMermaidQuadrant, parseMermaidPie, parseMermaidMindmap } from "./mermaid-uml-parser";
import { parseMermaidState } from "./mermaid-state";
import { parseMermaidGantt } from "./diagram-gantt";
import { parseMermaidJourney } from "./diagram-journey";
import { parseMermaidXychart } from "./xychart-mermaid";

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

interface ParsedNode {
  id: string;
  label: string;
  shape: string;
}

interface ParsedEdge {
  from: string;
  to: string;
  label?: string;
  dash?: boolean;
  // Endpoint marker at the `to` side: arrowhead / open circle / cross. `none` = open link (e.g. ---, ===).
  // Not yet wired into rendering (drawing new endpoint markers is a follow-up) — captured for correctness only.
  endMarker?: "arrow" | "circle" | "cross" | "none";
  // <--> / <-.-> etc: arrowhead at both ends.
  bidirectional?: boolean;
}

// ── Node shape detection from Mermaid syntax ──

function parseNodeDef(raw: string): ParsedNode | null {
  const s = raw.trim();
  if (!s) return null;

  let m: RegExpMatchArray | null;

  // id(("label")) → circle (must be before rounded_rect)
  m = s.match(/^(\w+)\(\("?(.+?)"?\)\)/);
  if (m) return { id: m[1], label: m[2], shape: "circle" };

  // id(["label"]) → stadium (pill/terminal — must be before rounded_rect)
  m = s.match(/^(\w+)\(\["?(.+?)"?\]\)/);
  if (m) return { id: m[1], label: m[2], shape: "stadium" };

  // id{{"label"}} → hexagon (double brace; #269 — was mis-mapped to diamond)
  m = s.match(/^(\w+)\{\{"?(.+?)"?\}\}/);
  if (m) return { id: m[1], label: m[2], shape: "hexagon" };

  // id[("label")] → cylinder/database (#269 — was flattened to rect)
  m = s.match(/^(\w+)\[\("?(.+?)"?\)\]/);
  if (m) return { id: m[1], label: m[2], shape: "cylinder" };

  // id[["label"]] → subroutine (must be before the generic rect bracket)
  m = s.match(/^(\w+)\[\["?(.+?)"?\]\]/);
  if (m) return { id: m[1], label: m[2], shape: "subroutine" };

  // id[/"label"/] → parallelogram (must be before the generic rect bracket)
  m = s.match(/^(\w+)\[\/"?(.+?)"?\/\]/);
  if (m) return { id: m[1], label: m[2], shape: "parallelogram" };

  // id["label"] → rect
  m = s.match(/^(\w+)\["(.+?)"\]/);
  if (m) return { id: m[1], label: m[2], shape: "rect" };

  // id[label] → rect (no quotes)
  m = s.match(/^(\w+)\[(.+?)\]/);
  if (m) return { id: m[1], label: m[2], shape: "rect" };

  // id("label") → rounded_rect
  m = s.match(/^(\w+)\("(.+?)"\)/);
  if (m) return { id: m[1], label: m[2], shape: "rounded_rect" };

  // id(label) → rounded_rect (no quotes)
  m = s.match(/^(\w+)\((.+?)\)/);
  if (m) return { id: m[1], label: m[2], shape: "rounded_rect" };

  // id{label} → diamond (single brace, quotes optional)
  m = s.match(/^(\w+)\{"?(.+?)"?\}/);
  if (m) return { id: m[1], label: m[2], shape: "diamond" };

  // id>label] → asymmetric
  m = s.match(/^(\w+)>(.+?)\]/);
  if (m) return { id: m[1], label: m[2], shape: "rect" };

  // bare id (no shape syntax)
  m = s.match(/^(\w+)$/);
  if (m) return { id: m[1], label: m[1], shape: "rect" };

  return null;
}

// ── Parse edge line ──
// Handles: A --> B, A -->|label| B, A -.-> B, chained A --> B --> C

function parseEdgeLine(line: string): { nodes: ParsedNode[]; edges: ParsedEdge[] } | null {
  const nodes: ParsedNode[] = [];
  const edges: ParsedEdge[] = [];

  // Regex to match: nodeExpr (arrow with optional label) nodeExpr ...
  // Line body: dotted (-.-+), plain dashes (-{2,}, any length — e.g. --->, ----->), or thick (={2,}, e.g. ==>).
  // Optional leading `<` and trailing endpoint char (>/o/x) — e.g. <-->, --o, --x, ==>.
  // Label patterns: -->|label|, ==>|label|
  const arrowRe = /\s+(<)?(-\.-+|-{2,}|={2,})([>ox])?\s*(?:\|([^|]*)\|\s*)?/g;

  // Find all arrows and their positions
  const arrows: {
    index: number;
    end: number;
    label?: string;
    dash?: boolean;
    endMarker: "arrow" | "circle" | "cross" | "none";
    bidirectional: boolean;
  }[] = [];
  let m: RegExpExecArray | null;
  while ((m = arrowRe.exec(line)) !== null) {
    const startArrow = m[1] === "<";
    const body = m[2];
    const endMarker = m[3] === ">" ? "arrow" : m[3] === "o" ? "circle" : m[3] === "x" ? "cross" : "none";
    arrows.push({
      index: m.index,
      end: m.index + m[0].length,
      label: m[4] || undefined,
      dash: body.includes("."), // -.-> = a dashed/dotted edge
      endMarker,
      bidirectional: startArrow && endMarker === "arrow",
    });
  }

  if (arrows.length === 0) return null;

  // Extract node expressions between arrows
  const nodeExprs: string[] = [];
  const edgeLabels: (string | undefined)[] = [];

  // First node: from start of line to first arrow
  nodeExprs.push(line.substring(0, arrows[0].index).trim());

  for (let i = 0; i < arrows.length; i++) {
    edgeLabels.push(arrows[i].label);
    const start = arrows[i].end;
    const end = i + 1 < arrows.length ? arrows[i + 1].index : line.length;
    nodeExprs.push(line.substring(start, end).trim());
  }

  // Parse each node expression
  const parsedNodes: (ParsedNode | null)[] = nodeExprs.map(expr => parseNodeDef(expr));

  for (const pn of parsedNodes) {
    if (pn) nodes.push(pn);
  }

  // Create edges
  for (let i = 0; i < parsedNodes.length - 1; i++) {
    const from = parsedNodes[i];
    const to = parsedNodes[i + 1];
    if (from && to) {
      edges.push({
        from: from.id,
        to: to.id,
        label: edgeLabels[i],
        dash: arrows[i]?.dash,
        endMarker: arrows[i]?.endMarker,
        bidirectional: arrows[i]?.bidirectional,
      });
    }
  }

  return { nodes, edges };
}

// ── Main converter ──

interface ParsedGroup {
  id: string;
  label: string;
  parent?: string;
  nodeIds: string[];
}

/** Public entry: strip optional Mermaid frontmatter (`---\ntitle: …\n---`), capture the
 *  title, parse the body, then inject the title (graph-family diagrams have no native
 *  title slot, so it's carried in frontmatter — see diagramSpecToMermaid). */
export function mermaidToDiagramSpec(mermaidSyntax: string): DiagramSpec | null {
  const trimmed = mermaidSyntax.trim();
  const fm = trimmed.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (!fm) return mermaidBodyToSpec(trimmed);
  const tm = fm[1].match(/^\s*title:\s*(.+?)\s*$/m);
  let title: string | undefined;
  if (tm) {
    try { title = JSON.parse(tm[1].trim()); } catch { title = tm[1].trim().replace(/^["']|["']$/g, ""); }
  }
  const spec = mermaidBodyToSpec(trimmed.slice(fm[0].length));
  if (spec && title && !spec.title) spec.title = title;
  return spec;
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

  function addNode(node: ParsedNode) {
    if (!allNodes.has(node.id)) {
      allNodes.set(node.id, node);
    }
    // Assign to current group if inside a subgraph
    if (groupStack.length > 0 && !nodeToGroup.has(node.id)) {
      const currentGroup = groupStack[groupStack.length - 1];
      currentGroup.nodeIds.push(node.id);
      nodeToGroup.set(node.id, currentGroup.id);
    }
  }

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.startsWith("%%") || line.startsWith("style") || line.startsWith("classDef") || line.startsWith("class ")) {
      continue;
    }

    // subgraph id["label"] or subgraph id[label] or subgraph label
    const subgraphMatch = line.match(/^subgraph\s+(\w+)\s*\["?(.+?)"?\]/) ||
      line.match(/^subgraph\s+(\w+)\s*$/);
    if (subgraphMatch) {
      const group: ParsedGroup = {
        id: subgraphMatch[1],
        label: subgraphMatch[2] || subgraphMatch[1],
        ...(groupStack.length > 0 ? { parent: groupStack[groupStack.length - 1].id } : {}),
        nodeIds: [],
      };
      groupStack.push(group);
      groups.push(group);
      continue;
    }

    // end (close subgraph)
    if (line === "end") {
      groupStack.pop();
      continue;
    }

    // Try as edge line first
    const result = parseEdgeLine(line);
    if (result && (result.edges.length > 0 || result.nodes.length > 0)) {
      for (const node of result.nodes) {
        addNode(node);
      }
      for (const edge of result.edges) {
        allEdges.push(edge);
      }
      continue;
    }

    // Try as standalone node definition
    const node = parseNodeDef(line);
    if (node) {
      addNode(node);
      continue;
    }

    // Try as bare node id reference inside subgraph
    const bareRef = line.match(/^(\w+)$/);
    if (bareRef && groupStack.length > 0) {
      // Just a node reference inside subgraph, assign to group
      if (!allNodes.has(bareRef[1])) {
        allNodes.set(bareRef[1], { id: bareRef[1], label: bareRef[1], shape: "rect" });
      }
      const currentGroup = groupStack[groupStack.length - 1];
      if (!nodeToGroup.has(bareRef[1])) {
        currentGroup.nodeIds.push(bareRef[1]);
        nodeToGroup.set(bareRef[1], currentGroup.id);
      }
    }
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
    })),
    edges: allEdges.map(e => ({
      from: e.from,
      to: e.to,
      ...(e.label ? { label: e.label } : {}),
      ...(e.dash ? { style: { dash: true } } : {}),
    })),
    groups: groups.map(g => ({
      id: g.id,
      label: g.label,
      ...(g.parent ? { parent: g.parent } : {}),
    })),
  };

  const result = DiagramSpecSchema.safeParse(raw);
  return result.success ? result.data : null;
}

// ── Serializers (DiagramSpec → text): split out for R1, re-exported here ──
export { diagramSpecToMermaid, dumpDiagramLikeSource, diagramSpecToYaml, canSerializeToMermaid } from "./diagram-serialize";
