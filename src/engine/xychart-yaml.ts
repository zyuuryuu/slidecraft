/**
 * xychart-yaml.ts — the `xychart` part of a diagram's canonical YAML (from diagram-serialize; #1126 adds the marks). A
 * setting that is not written is left out, so an older chart prints as it did. Pure logic (R2).
 */
import type { XyChart } from "./schema-charts";

const q = (s: string | undefined | null) => `"${String(s ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export function xychartYaml(xc: XyChart): string {
  let yaml = `\nxychart:\n  xlabel: ${q(xc.xlabel)}\n  ylabel: ${q(xc.ylabel)}\n  ymin: ${xc.ymin}\n`;
  const set = (key: keyof XyChart, write: (v: never) => string = String) => {
    if (xc[key] !== undefined) yaml += `  ${key}: ${write(xc[key] as never)}\n`;
  };
  for (const key of ["ymax", "style", "horizontal", "labels"] as const) set(key);
  if (xc.totals) set("totals", JSON.stringify);
  if (xc.highlight) set("highlight", JSON.stringify);
  set("ylabel2", JSON.stringify);
  for (const key of ["ymin2", "ymax2", "legend"] as const) set(key);
  for (const key of ["lines", "growth", "notes", "table", "groups", "colors"] as const) set(key, JSON.stringify);
  yaml += `  categories: ${JSON.stringify(xc.categories)}\n`;
  yaml += xc.series?.length ? `  series:\n` : `  series: []\n`;
  for (const s of xc.series ?? []) yaml += `    - kind: ${s.kind}\n      name: ${q(s.name)}\n${s.axis ? `      axis: ${s.axis}\n` : ""}      values: ${JSON.stringify(s.values)}\n`;
  return yaml;
}
