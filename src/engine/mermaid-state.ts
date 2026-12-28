/**
 * mermaid-state.ts — Mermaid `stateDiagram` ↔ DiagramSpec.
 *
 * States are rounded boxes, `[*]` is a start / end dot. A composite state (`state Active { … }`) is a group for what it
 * holds plus a node of the same id for the lines that end at it — the node is the frame itself (nested-layout's
 * isFrameNode), so no new kind of element is needed (#268).
 *
 * Pure (R2).
 */
import { DiagramSpecSchema, type DiagramSpec, type Node } from "./schema";
import { isFrameNode } from "./nested-layout";

const DIRECTION: Record<string, DiagramSpec["direction"]> = { TB: "TB", TD: "TB", LR: "LR", RL: "RL", BT: "BT" };

/** Parse a `stateDiagram` / `stateDiagram-v2`. Every composite state has its own `[*]`, and so has every region
 *  (`--`) in it. The direction of the whole diagram counts; one inside a composite state has no counterpart here. */
export function parseMermaidState(lines: string[]): DiagramSpec | null {
  const nodes = new Map<string, { id: string; label: string; shape: string; group?: string }>();
  const groups = new Map<string, { id: string; parent?: string }>();
  const edges: Array<{ from: string; to: string; label?: string }> = [];
  const open: Array<{ id: string; region: number }> = [];
  let direction: DiagramSpec["direction"] = "TB";

  const here = (): { group?: string } => (open.length ? { group: open[open.length - 1].id } : {});
  // `[*]` means the initial state as a source, the final state as a target.
  const ensure = (raw: string, asTarget: boolean): string => {
    if (raw !== "[*]") {
      if (!nodes.has(raw)) nodes.set(raw, { id: raw, label: raw, shape: "rounded_rect", ...here() });
      return raw;
    }
    const inside = open[open.length - 1];
    const id = `${asTarget ? "__end" : "__start"}${inside ? `_${inside.id}${inside.region ? `_${inside.region}` : ""}` : ""}`;
    if (!nodes.has(id)) nodes.set(id, { id, label: "", shape: asTarget ? "end" : "start", ...here() });
    return id;
  };

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.startsWith("%%")) continue;
    if (line === "}") { open.pop(); continue; }
    if (/^-{2,}$/.test(line)) { if (open.length) open[open.length - 1].region++; continue; }
    const dir = line.match(/^direction\s+(TB|TD|LR|RL|BT)\b/i);
    if (dir) { if (!open.length) direction = DIRECTION[dir[1].toUpperCase()]; continue; }
    // `state "Label" as X` (custom label), `state X`, and either of them with `{` for a composite state
    const decl = line.match(/^state\s+"([^"]+)"\s+as\s+(\w+)/) ?? line.match(/^state\s+()(\w+)/);
    if (decl) {
      const [, label, id] = decl;
      const before = nodes.get(id);
      const composite = line.endsWith("{");
      // where a state is written out is where it stands, even if a line named it earlier
      const place = composite ? here() : { group: before ? before.group : here().group };
      nodes.set(id, { id, label: label || before?.label || id, shape: "rounded_rect", ...(place.group ? { group: place.group } : {}) });
      if (composite) {
        groups.set(id, { id, ...(open.length ? { parent: open[open.length - 1].id } : {}) });
        open.push({ id, region: 0 });
      }
      continue;
    }
    // transition: A --> B [: label]   (A or B may be [*])
    const t = line.match(/^(\[\*\]|\w+)\s*-->\s*(\[\*\]|\w+)\s*(?::\s*(.+))?$/);
    if (t) edges.push({ from: ensure(t[1], false), to: ensure(t[2], true), label: t[3]?.trim() || undefined });
  }
  if (nodes.size === 0) return null;
  // `state X { }` with nothing in it is an ordinary state.
  const holdsState = (id: string): boolean => [...nodes.values()].some((n) => n.group === id);
  const r = DiagramSpecSchema.safeParse({
    type: "flowchart", direction, nodes: [...nodes.values()], edges,
    groups: [...groups.values()].filter((g) => holdsState(g.id)).map((g) => ({ ...g, label: nodes.get(g.id)!.label, style: { border_dash: false } })),
  });
  return r.success ? r.data : null;
}

/** Can the diagram be written as a `stateDiagram` and read back the same? */
export function canWriteState(spec: DiagramSpec): boolean {
  return spec.lanes.length === 0 && spec.nodes.every((n) => !n.style)
    && spec.groups.every((g) => spec.nodes.some((n) => n.id === g.id && isFrameNode(spec, n)));
}

const isDot = (n: Node | undefined): boolean => n?.shape === "start" || n?.shape === "end";

export function stateSpecToMermaid(spec: DiagramSpec): string {
  const byId = new Map(spec.nodes.map((n) => [n.id, n]));
  const parentOf = (id: string): string | undefined => spec.groups.find((g) => g.id === id)?.parent ?? byId.get(id)?.group;
  const ref = (id: string): string => (isDot(byId.get(id)) ? "[*]" : id);
  const around = (id: string): (string | undefined)[] => {
    const up = parentOf(id);
    return up === undefined ? [undefined] : [up, ...around(up)];
  };
  /** The composite state a line is written in: the dot's own, else the innermost one that holds both ends. */
  const placeOf = (e: DiagramSpec["edges"][number]): string | undefined => {
    const dot = [e.from, e.to].find((id) => isDot(byId.get(id)));
    return dot ? parentOf(dot) : around(e.from).find((g) => around(e.to).includes(g));
  };
  const write = (group: string | undefined, pad: string): string => {
    let s = "";
    for (const n of spec.nodes) {
      if (isDot(n) || parentOf(n.id) !== group) continue; // pseudo-states are implicit ([*])
      const named = n.label && n.label !== n.id ? `state "${n.label}" as ${n.id}` : `state ${n.id}`;
      if (spec.groups.some((g) => g.id === n.id)) s += `${pad}${named} {\n${write(n.id, `${pad}  `)}${pad}}\n`;
      // a custom label (≠ id) needs its declaration; so does a plain state inside a composite one, to stay in it
      else if (n.label !== n.id || group !== undefined) s += `${pad}${named}\n`;
    }
    for (const e of spec.edges) {
      if (placeOf(e) === group) s += `${pad}${ref(e.from)} --> ${ref(e.to)}${e.label ? ` : ${e.label}` : ""}\n`;
    }
    return s;
  };
  const direction = spec.direction === "TB" ? "" : `  direction ${spec.direction}\n`;
  return `stateDiagram-v2\n${direction}${write(undefined, "  ")}`;
}
