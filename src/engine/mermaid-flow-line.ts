/**
 * mermaid-flow-line.ts — one statement of a Mermaid flowchart (`A[受付]-->B & C -- はい --> D`) → its boxes and lines.
 * Split from mermaid-to-diagram (R1). It reads from left to right and must use up the whole statement: anything it
 * does not know returns null, so the caller hands the figure to Mermaid itself instead of drawing a part of it
 * (#1136: the rest of the line used to be dropped without a word). Pure logic (R2).
 */

export interface ParsedNode {
  id: string;
  label: string;
  shape: string;
  /** Written without a shape (`A`): a later `A["…"]` names the box. */
  bare?: boolean;
  /** `A:::hot` = the class it is drawn with (mermaid-flow-style). */
  className?: string;
}

export interface ParsedEdge {
  from: string;
  to: string;
  label?: string;
  dash?: boolean;
  /** `==>` */
  thick?: boolean;
  // Endpoint marker at the `to` side: arrowhead / open circle / cross. `none` = open link (e.g. ---, ===), drawn
  // without a head. Circle and cross are drawn as an arrowhead (new endpoint markers are a follow-up).
  endMarker?: "arrow" | "circle" | "cross" | "none";
  // <--> / <-.-> etc: arrowhead at both ends.
  bidirectional?: boolean;
}

/** Letters of any script (`受付 --> 審査`), and `-` / `.` between them (`node-1`), as Mermaid allows. */
const ID = /^[\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*/u;

/** Bracket forms after the id; the first that matches wins, so the longer brackets stand first. */
const SHAPES: readonly [RegExp, string][] = [
  [/^\(\(\("?(.+?)"?\)\)\)/, "circle"], // double circle: drawn as one
  [/^\(\("?(.+?)"?\)\)/, "circle"],
  [/^\(\["?(.+?)"?\]\)/, "stadium"],
  [/^\{\{"?(.+?)"?\}\}/, "hexagon"], // double brace; #269 — was mis-mapped to diamond
  [/^\[\("?(.+?)"?\)\]/, "cylinder"], // #269 — was flattened to rect
  [/^\[\["?(.+?)"?\]\]/, "subroutine"],
  [/^\[[/\\]"?(.+?)"?[/\\]\]/, "parallelogram"], // the slanted forms `[/…/]` `[/…\]` are drawn as one
  [/^\["(.+?)"\]/, "rect"],
  [/^\[(.+?)\]/, "rect"],
  [/^\("(.+?)"\)/, "rounded_rect"],
  [/^\((.+?)\)/, "rounded_rect"],
  [/^\{"(.+?)"\}/, "diamond"],
  [/^\{(.+?)\}/, "diamond"],
  [/^>"?(.+?)"?\]/, "rect"], // asymmetric
];

const LINK = /^\s*(<)?(-\.+-|-{2,}|={2,})([>ox](?![\p{L}\p{N}_])|>)?/u;
/** `-- text -->`, `== text ==>`, `-. text .->`: the text stands inside the line. */
const TEXT_LINK = /^\s*(<)?(?:--\s*((?![ox]\s)[^\s\->|][^|]*?)\s*-{2,}|==\s*([^\s=>|][^|]*?)\s*={2,}|-\.\s*([^\s.\->|][^|]*?)\s*\.+-)([>ox](?![\p{L}\p{N}_])|>)?/u;
const PIPE_LABEL = /^\s*\|([^|]*)\|/;
const MARKER = { ">": "arrow", o: "circle", x: "cross" } as const;

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/s, "$1").trim();

/** One flowchart statement, or null when some of it is not known here. A statement of one box has no edges. */
export function parseFlowStatement(statement: string): { nodes: ParsedNode[]; edges: ParsedEdge[] } | null {
  let rest = statement.trim();
  const take = (re: RegExp): RegExpMatchArray | null => {
    const m = rest.match(re);
    if (m) rest = rest.slice(m[0].length);
    return m;
  };

  const node = (): ParsedNode | null => {
    const id = take(ID)?.[0];
    if (!id) return null;
    let found: ParsedNode = { id, label: id, shape: "rect", bare: true };
    for (const [re, shape] of SHAPES) {
      const m = take(re);
      if (m) { found = { id, label: m[1], shape }; break; }
    }
    const className = take(/^:::([\w-]+)/)?.[1];
    return className ? { ...found, className } : found;
  };
  const group = (): ParsedNode[] | null => {
    const out: ParsedNode[] = [];
    do {
      const n = node();
      if (!n) return null;
      out.push(n);
    } while (take(/^\s*&\s*/));
    return out;
  };

  let from = group();
  if (!from) return null;
  const nodes = [...from];
  const edges: ParsedEdge[] = [];
  while (rest.trim()) {
    const text = take(TEXT_LINK);
    const plain = text ? null : take(LINK);
    if (!text && !plain) return null;
    const head = (text ? text[5] : plain![3]) as keyof typeof MARKER | undefined;
    const label = unquote((text ? text[2] ?? text[3] ?? text[4] : take(PIPE_LABEL)?.[1]) ?? "") || undefined;
    const dash = text ? text[4] !== undefined : plain![2].includes(".");
    const thick = text ? text[3] !== undefined : plain![2].startsWith("=");
    const endMarker = head ? MARKER[head] : "none";
    const bidirectional = (text ?? plain)![1] === "<" && endMarker === "arrow";
    take(/^\s+/);
    const to = group();
    if (!to) return null;
    nodes.push(...to);
    for (const a of from) for (const b of to) edges.push({ from: a.id, to: b.id, label, dash, thick, endMarker, bidirectional });
    from = to;
  }
  return { nodes, edges };
}

/** A line's statements: `;` ends one, except inside quotes or brackets. */
export function flowStatements(line: string): string[] {
  const out: string[] = [];
  let current = "", quoted = false, depth = 0;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && "[({".includes(ch)) depth++;
    else if (!quoted && "])}".includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === ";" && !quoted && depth === 0) { out.push(current); current = ""; } else current += ch;
  }
  return [...out, current].map((s) => s.trim()).filter((s) => s !== "");
}

/** `subgraph id["label"]`, `subgraph id [label]`, `subgraph label of any words`; null = not a subgraph line. */
export function parseSubgraph(statement: string): { id: string; label: string } | null {
  const m = statement.match(/^subgraph\s+(.+)$/);
  if (!m) return null;
  const named = m[1].match(/^([^\s["]+)\s*\["?(.+?)"?\]$/);
  if (named) return { id: named[1], label: named[2] };
  const label = unquote(m[1]);
  return { id: label.replace(/\s+/g, "_"), label };
}

/** Lines that say how it looks or behaves, not what is in it. */
export const isFlowStyling = (s: string): boolean => /^(?:%%|(?:style|linkStyle|classDef|class|click|direction|accTitle|accDescr)\b)/.test(s);
