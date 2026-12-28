/**
 * chart-data-check.ts — #1090 never-silent: a chart whose data was not read the way it was written. `1,200` in a
 * YAML list is two numbers and `1,000万円` two names, so the chart shows plausible wrong amounts; a setting name the
 * schema does not know is dropped. Only observes: the chart is drawn from what was read. Pure logic (R2).
 */
import { loadDiagramYaml } from "./diagram-yaml";
import {
  GanttSchema, KpiSchema, PieSettingsSchema, QuadrantSchema, RadarSchema, ScatterSchema, XyChartSchema, type DiagramSpec,
} from "./schema";
import { drawnSeries } from "./xychart-data";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

// ── items and values that do not match ──

interface WrittenList { names: boolean; items: number; joined: number; certain: boolean; example?: string }

/** `1,200` / `1,000万円`: up to three digits, then groups of exactly three with no space after the comma. */
const GROUPED = /(?<![^\s,])([+-]?\d{1,3}(?:,\d{3})+)(?!\d)([^,]*)/g;

/** The item / value lists written on one bracket, and the numbers in them that a comma cuts. */
function writtenLists(source: string): WrittenList[] {
  const lists = source.matchAll(/(categories|axes|values)["']?\s*:\s*\[((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\]"'])*)\]/g);
  return [...lists].map(([, key, written]) => {
    const body = written.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, "_"); // a quoted comma does not cut
    const found = [...body.matchAll(GROUPED)];
    const items = body.split(",").length;
    const extra = found.reduce((n, m) => n + m[1].split(",").length - 1, 0);
    // `[100,200]` is also how a tight list is written. It is one number for sure when it goes on in words
    // (1,000万円) or when a group starts with 0 (nobody writes the number 050).
    const sure = found.find((m) => m[2].trim() !== "" || /,0/.test(m[1]));
    return { names: key !== "values", items, joined: items - extra, certain: !!sure, example: (sure ?? found[0])?.slice(1).join("").trim() };
  });
}

function writeAs(l: WrittenList): string {
  if (l.names) return `カンマを含む項目名は引用符で囲み、\`"${l.example}"\` と書きます`;
  return `数字にカンマは付けず、\`${l.example}\` は \`${l.example?.replace(/,/g, "")}\` と書きます`;
}

/** The items of a chart against the values of each series (xychart / radar); undefined when they agree. */
export function dataMismatch(spec: DiagramSpec, source: string): string | undefined {
  const names = spec.type === "xychart" ? spec.xychart?.categories : spec.type === "radar" ? spec.radar?.axes : undefined;
  if (!names) return undefined;
  const series = spec.type === "xychart" ? drawnSeries(spec.xychart!) : spec.radar!.series;
  const wrong = series.flatMap((s, i) => (s.values.length === names.length ? [] : [`${s.name || `系列 ${i + 1}`} ${s.values.length} つ`]));
  const cut = writtenLists(source).filter((l) => l.example);
  // Names and numbers both cut can agree by chance: 1,000万円未満 / 1,000万円以上 with 1,200 / 1,350 is 4 and 4.
  if (wrong.length === 0 && !cut.some((l) => l.certain)) return undefined;
  const hints = [cut.find((l) => l.names), cut.find((l) => !l.names)].flatMap((l) => (l ? [writeAs(l)] : []));
  const fix = hints.length ? hints.join("。") : "項目と同じ数の値を書いてください（値の無い項目は空のまま、余った値は描きません）";
  if (wrong.length === 0) return `グラフの数字か項目名がカンマの所で分かれ、違う内容で描かれています。${fix}`;
  return `グラフの項目 ${names.length} つに対して、値の数が合いません（${wrong.join(" / ")}）。${fix}`;
}

// ── settings nobody reads ──

const SETTINGS: Record<string, { shape: Obj }> = {
  xychart: XyChartSchema, pie: PieSettingsSchema, scatter: ScatterSchema, radar: RadarSchema, kpi: KpiSchema,
  gantt: GanttSchema, quadrant: QuadrantSchema,
};
const STYLES: Record<string, readonly string[]> = {
  xychart: XyChartSchema.shape.style.unwrap().options,
  pie: PieSettingsSchema.shape.style.unwrap().options,
  gantt: GanttSchema.shape.style.unwrap().options,
};

interface Unknown { where: string; key: string }

/** The keys written in the source that are gone once the schema has read it. */
function droppedKeys(raw: unknown, read: unknown, where = ""): Unknown[] {
  if (Array.isArray(raw)) return Array.isArray(read) ? raw.flatMap((v, i) => droppedKeys(v, read[i], where)) : [];
  if (!isObj(raw) || !isObj(read)) return [];
  return Object.entries(raw).flatMap(([key, v]) => (Object.hasOwn(read, key) ? droppedKeys(v, read[key], key) : [{ where, key }]));
}

/** What the author most likely meant by an unknown key, or the names there are. */
function advice(type: string, { where, key }: Unknown): string {
  if (/^\d{3}$/.test(key)) return "数字にカンマは付けず、`1,200` は `1200` と書きます";
  if (STYLES[type]?.includes(key)) return `${type} の下に style: ${key} と書きます`;
  const known = Object.keys(SETTINGS[type].shape);
  if (where === "" && known.includes(key)) return `${key} は ${type} の下に書きます`;
  return where === type || where === "" ? `${type} の下に書けるもの: ${known.join(" / ")}` : "";
}

/** Settings of a chart that have no meaning and are ignored; undefined when there are none. */
export function unknownSettings(spec: DiagramSpec, source: string): string | undefined {
  if (!Object.hasOwn(SETTINGS, spec.type)) return undefined;
  const all = droppedKeys(loadDiagramYaml(source), spec);
  const found = all.filter((u, i) => all.findIndex((o) => o.where === u.where && o.key === u.key) === i);
  if (found.length === 0) return undefined;
  const named = found.map((u) => (u.where ? `${u.where} の ${u.key}` : u.key));
  const hints = [...new Set(found.map((u) => advice(spec.type, u)).filter(Boolean))];
  return `グラフに無い設定名が書かれていて、無視されます: ${named.join(" / ")}${hints.length ? `。${hints.join("。")}` : ""}`;
}
