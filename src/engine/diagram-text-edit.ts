/**
 * diagram-text-edit.ts — #990: change ONE text of a diagram (a box's name / sub-label, an arrow's label) in its
 * YAML / JSON source and leave every other character as it was — comments, flow style, quoting.
 *
 * It never decides on its own what a line means: each candidate replacement is parsed and kept only when the
 * result equals the intended object. When none does (block scalars, anchors …) the whole source is re-dumped,
 * as the AI's nodeUpdate / edgeUpdate do. Arrows are addressed by position, since a sequence diagram has many
 * with the same ends (edgeUpdate's from / to would change the first). Pure (R2).
 */
import { loadYaml } from "./yaml-io";
import { loadDiagramYaml, typedLineBreaks } from "./diagram-yaml";
import { dumpDiagramLikeSource } from "./diagram-serialize";

export type DiagramTextTarget = { list: "nodes"; index: number; key: "label" | "sublabel" } | { list: "edges"; index: number; key: "label" };

type Obj = Record<string, unknown>;
export interface DiagramTexts {
  nodes: { id: string; label: string; sublabel: string }[];
  edges: { from: string; to: string; label: string }[];
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === "object") : []);

/** The texts of a diagram source; null when it cannot be read. */
export function readDiagramTexts(source: string): DiagramTexts | null {
  try {
    const raw = loadDiagramYaml(source) as Obj | undefined;
    if (!raw || typeof raw !== "object") return null;
    return {
      nodes: objects(raw.nodes).map((n) => ({ id: str(n.id), label: str(n.label), sublabel: str(n.sublabel) })),
      edges: objects(raw.edges).map((e) => ({ from: str(e.from), to: str(e.to), label: str(e.label) })),
    };
  } catch {
    return null;
  }
}

/** Key-order-independent text of a value, to compare two parsed sources. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canon(x)}`).join(",")}}`;
  return JSON.stringify(v) ?? "undefined";
}

interface Hit { lineStart: number; keyAt: number; quote: string; valueAt: number; ends: number[] }

/** Every `key: value` in the source, with the places the value may end, shortest first (keeps a trailing comment). */
function findKey(source: string, key: string): Hit[] {
  const hits: Hit[] = [];
  const re = new RegExp(`(^|[\\s{,])(["']?)${key}\\2[ \\t]*:[ \\t]*`, "gm");
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const keyAt = m.index + m[1].length;
    const valueAt = m.index + m[0].length;
    const line = source.slice(valueAt).match(/^[^\n]*/)![0];
    const quoted = line.match(/^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/);
    const lengths = quoted ? [quoted[0].length] : [line.trimEnd().length, line.replace(/\s+#.*$/, "").trimEnd().length, line.search(/\s*[,}\]]/)];
    hits.push({ lineStart: source.lastIndexOf("\n", keyAt - 1) + 1, keyAt, quote: m[2], valueAt, ends: [...new Set(lengths.filter((n) => n >= 0))].sort((a, b) => a - b).map((n) => valueAt + n) });
  }
  return hits;
}

/** Ways to write `value`: as it is (when the parse gives it back), else quoted. */
const spellings = (value: string, quoted: boolean) => (quoted || value.includes("\n") ? [JSON.stringify(value)] : [value, JSON.stringify(value)]);

function* candidates(source: string, t: DiagramTextTarget, value: string, had: boolean): Generator<string> {
  const splice = (from: number, to: number, text: string) => source.slice(0, from) + text + source.slice(to);
  if (had && value !== "") {
    for (const h of findKey(source, t.key)) for (const end of h.ends) for (const s of spellings(value, /^["']/.test(source.slice(h.valueAt, end)))) yield splice(h.valueAt, end, s);
    return;
  }
  if (had) {
    for (const h of findKey(source, t.key)) for (const end of h.ends) {
      if (source.slice(h.lineStart, h.keyAt).trim() === "") yield splice(h.lineStart, source.indexOf("\n", end) < 0 ? source.length : source.indexOf("\n", end) + 1, "");
      const comma = source.slice(0, h.keyAt).match(/,\s*$/);
      if (comma) yield splice(h.keyAt - comma[0].length, end, "");
    }
    return;
  }
  // A new key goes right after the one a reader expects before it.
  for (const h of findKey(source, t.list === "nodes" ? "label" : "to")) for (const end of h.ends) for (const s of spellings(value, h.quote !== "")) {
    const text = `${h.quote}${t.key}${h.quote}: ${s}`;
    yield splice(end, end, `\n${" ".repeat(h.keyAt - h.lineStart)}${text}`);
    yield splice(end, end, `, ${text}`);
  }
}

/** `source` with one text changed; "" removes a sub-label / arrow label (a box keeps an empty name). */
export function setDiagramText(source: string, t: DiagramTextTarget, value: string): string {
  let raw: Obj;
  try {
    raw = loadYaml(source) as Obj;
  } catch {
    return source;
  }
  const list = raw && typeof raw === "object" ? raw[t.list] : undefined;
  const item = Array.isArray(list) ? objects(list)[t.index] : undefined;
  if (!item || typedLineBreaks(str(item[t.key])) === value) return source;
  const had = item[t.key] !== undefined;
  const keepEmpty = t.list === "nodes" && t.key === "label";
  if (value === "" && !keepEmpty) delete item[t.key];
  else item[t.key] = value;
  const want = canon(raw);
  const seen = new Set<string>();
  // An emptied name is written "" (a bare `label:` would read as null).
  const tries = value === "" && keepEmpty
    ? findKey(source, "label").flatMap((h) => h.ends.map((end) => `${source.slice(0, h.valueAt)}""${source.slice(end)}`))
    : candidates(source, t, value, had);
  for (const text of tries) {
    if (seen.has(text)) continue;
    seen.add(text);
    try {
      if (canon(loadYaml(text)) === want) return text;
    } catch { /* not valid → next */ }
  }
  return dumpDiagramLikeSource(raw, source);
}
