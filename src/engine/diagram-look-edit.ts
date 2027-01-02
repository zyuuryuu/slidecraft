/**
 * diagram-look-edit.ts — the slide form's edits of how a box-and-line figure looks: its direction, and the colours of a box.
 * The direction is changed in place, so that every other character of the source stays as it was. Pure (R2).
 */
import { DiagramSpecSchema, type DiagramSpec, type NodeStyle } from "./schema";
import { loadDiagramYaml } from "./diagram-yaml";
import { dumpDiagramLikeSource } from "./diagram-serialize";

export type Direction = DiagramSpec["direction"];
export const DIRECTIONS: readonly Direction[] = ["LR", "TB", "RL", "BT"];
const HAS_DIRECTION: ReadonlySet<string> = new Set(["flowchart", "network", "orgchart"]);

const MERMAID_HEAD = /^((?:---\s*\n[\s\S]*?\n---\s*\n|[ \t]*(?:%%[^\n]*)?\n)*[ \t]*(?:graph|flowchart)[ \t]+)(TD|TB|LR|RL|BT)\b/i;

/** The spec and the raw object of a figure that has boxes, lines and a direction; null for every other one. */
function readBoxes(source: string): { spec: DiagramSpec; raw: Record<string, unknown> } | null {
  try {
    const raw = loadDiagramYaml(source);
    const spec = DiagramSpecSchema.safeParse(raw);
    return spec.success && HAS_DIRECTION.has(spec.data.type) ? { spec: spec.data, raw: raw as Record<string, unknown> } : null;
  } catch {
    return null;
  }
}

/** The direction a source asks for; null = it has none to choose (a chart, a sequence, an unreadable source). */
export function readDirection(source: string, format: "diagram" | "mermaid"): Direction | null {
  if (format === "diagram") return readBoxes(source)?.spec.direction ?? null;
  const d = source.match(MERMAID_HEAD)?.[2].toUpperCase();
  return d ? (d === "TD" ? "TB" : (d as Direction)) : null;
}

/** `source` with another direction. */
export function setDirection(source: string, format: "diagram" | "mermaid", direction: Direction): string {
  if (readDirection(source, format) === direction) return source;
  if (format === "mermaid") return source.replace(MERMAID_HEAD, (_m, head: string) => head + (direction === "TB" ? "TD" : direction));
  const read = readBoxes(source);
  if (!read) return source;
  const line = /^((["']?)direction\2[ \t]*:[ \t]*)(["']?)[A-Z]+\3/m;
  const text = line.test(source) ? source.replace(line, `$1$3${direction}$3`) : source.replace(/^type[ \t]*:[^\n]*$/m, (m) => `${m}\ndirection: ${direction}`);
  const now = readBoxes(text);
  const want = { ...read.raw, direction };
  return now && sameData(now.raw, want) ? text : dumpDiagramLikeSource(want, source);
}

const sameData = (a: unknown, b: unknown): boolean => {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, sorted(x)]) : v;
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
};

export type BoxLook = Pick<Partial<NodeStyle>, "fill" | "border" | "font_color" | "border_dash">;

/** The boxes of a figure with what each says about its own look; null when it has none. */
export function readBoxLooks(source: string): { id: string; label: string; look: BoxLook }[] | null {
  const read = readBoxes(source);
  if (!read || read.spec.nodes.length === 0) return null;
  const raw = read.raw.nodes as { style?: BoxLook }[];
  return read.spec.nodes.map((n, i) => ({ id: n.id, label: n.label, look: raw[i].style ?? {} }));
}

/** `source` with the look of the `index`-th box changed; a value of undefined goes back to what the template gives. */
export function setBoxLook(source: string, index: number, change: BoxLook): string {
  const read = readBoxes(source);
  const node = (read?.raw.nodes as { style?: BoxLook }[] | undefined)?.[index];
  if (!read || !node) return source;
  const style = Object.fromEntries(Object.entries({ ...node.style, ...change }).filter(([, v]) => v !== undefined && v !== false));
  if (Object.keys(style).length) node.style = style;
  else delete node.style;
  return dumpDiagramLikeSource(read.raw, source);
}
