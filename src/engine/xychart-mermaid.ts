/**
 * xychart-mermaid.ts — Mermaid `xychart-beta` text ↔ DiagramSpec (type "xychart"). Split from diagram-xychart (R1).
 * Pure logic (R2).
 */
import { hasExtras } from "./xychart-data";
import { DiagramSpecSchema, type DiagramSpec, type XyChart } from "./schema";

// ── parser ──
function bracketList(s: string): string[] {
  const m = s.match(/\[([^\]]*)\]/);
  return m ? m[1].split(",").map((x) => x.trim()).filter((x) => x.length > 0) : [];
}
function unquote(s: string): string {
  return s.replace(/^["']|["']$/g, "").trim();
}

/** An axis line split into its name and the rest (`[items]` or a range). The name is only what stands BEFORE
 *  the items: a quoted item is not a name (#1105). Mermaid also takes a name without quotes. */
function axisParts(line: string): { name: string; rest: string } {
  const body = line.replace(/^[xy]-axis\b/i, "").trim();
  const quoted = body.match(/^"([^"]*)"/);
  if (quoted) return { name: quoted[1], rest: body.slice(quoted[0].length) };
  const start = body.search(/\[|(?<!\S)-?\d+(?:\.\d+)?\s*-->/);
  return start < 0 ? { name: body, rest: "" } : { name: body.slice(0, start).trim(), rest: body.slice(start) };
}

/** Parse a Mermaid `xychart-beta` into a DiagramSpec (type "xychart"). */
export function parseMermaidXychart(lines: string[]): DiagramSpec | null {
  let title: string | undefined;
  let xlabel = "";
  let ylabel = "";
  let ymin = 0;
  let ymax: number | undefined;
  let categories: string[] = [];
  const series: { kind: "bar" | "line"; name: string; values: number[] }[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.startsWith("%%")) continue;
    const tm = line.match(/^title\s+(.+)$/i);
    if (tm) { title = unquote(tm[1].trim()); continue; }
    if (/^x-axis\b/i.test(line)) {
      const { name, rest } = axisParts(line);
      xlabel = name;
      categories = bracketList(rest).map(unquote);
      continue;
    }
    if (/^y-axis\b/i.test(line)) {
      const { name, rest } = axisParts(line);
      ylabel = name;
      const rng = rest.match(/(-?\d+(?:\.\d+)?)\s*-->\s*(-?\d+(?:\.\d+)?)/);
      if (rng) { ymin = +rng[1]; ymax = +rng[2]; }
      continue;
    }
    const bm = line.match(/^(bar|line)\b(.*)$/i);
    if (bm) {
      const nm = bm[2].match(/"([^"]*)"/);
      const values = bracketList(bm[2]).map(Number).filter((v) => !Number.isNaN(v));
      series.push({ kind: bm[1].toLowerCase() as "bar" | "line", name: nm ? nm[1] : "", values });
    }
  }
  if (series.length === 0) return null;
  const n = Math.max(categories.length, ...series.map((s) => s.values.length));
  if (categories.length === 0) categories = Array.from({ length: n }, (_, i) => String(i + 1));

  const r = DiagramSpecSchema.safeParse({
    type: "xychart", direction: "TB", title, nodes: [], edges: [],
    xychart: { xlabel, ylabel, ymin, ymax, categories, series },
  });
  return r.success ? r.data : null;
}

/** Whether Mermaid can say all of this chart (it has bars side by side and lines, nothing else). */
export const isPlainXychart = (x: XyChart): boolean =>
  !x.style && !x.horizontal && !x.labels && !x.totals && !x.highlight && !hasExtras(x) && x.series.every((s) => s.kind !== "area" && !s.axis);

/** DiagramSpec(xychart) → Mermaid `xychart-beta` text (round-trips the data). */
export function xychartSpecToMermaid(spec: DiagramSpec): string {
  const x = spec.xychart;
  let s = "xychart-beta\n";
  if (spec.title) s += `  title "${spec.title}"\n`;
  if (!x) return s;
  const xl = x.xlabel ? `"${x.xlabel}" ` : "";
  s += `  x-axis ${xl}[${x.categories.join(", ")}]\n`;
  const yr = x.ymax !== undefined ? ` ${x.ymin} --> ${x.ymax}` : "";
  s += `  y-axis "${x.ylabel}"${yr}\n`;
  for (const ser of x.series) s += `  ${ser.kind} [${ser.values.join(", ")}]\n`;
  return s;
}
