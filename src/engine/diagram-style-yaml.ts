/**
 * diagram-style-yaml.ts — the `style:` of a box or a line as YAML lines: only what differs from the looks the schema fills
 * in, so that a figure without a style of its own gets no lines. Pure (R2).
 */
import { EdgeStyleSchema, NodeStyleSchema, type EdgeStyle, type NodeStyle } from "./schema";

const FILLED_IN: Record<"node" | "edge", object> = { node: NodeStyleSchema.parse({}), edge: EdgeStyleSchema.parse({}) };

export function styleYaml(of: "node" | "edge", style: NodeStyle | EdgeStyle | undefined, pad: string): string {
  const auto = FILLED_IN[of] as Record<string, unknown>;
  const set = Object.entries(style ?? {}).filter(([k, v]) => v !== undefined && v !== auto[k]);
  return set.length ? `${pad}style:\n${set.map(([k, v]) => `${pad}  ${k}: ${JSON.stringify(v)}\n`).join("")}` : "";
}
