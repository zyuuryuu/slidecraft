/**
 * chart-table-edit.ts — #1068: the names and numbers of a chart's YAML / JSON source as tables, and the edits of
 * those tables written back to the source.
 *
 * One changed cell changes only its characters: like diagram-text-edit, every place that spells the old value is
 * tried and a result is kept only when it reads back as exactly the intended data, so comments, number spelling and
 * settings (style, labels, center …) stay. Adding or deleting a row / column re-dumps the source. A renamed or
 * deleted item is followed by the lists that point at it by name (`highlight`, `totals`). Pure (R2).
 */
import { loadDiagramYaml } from "./diagram-yaml";
import { dumpDiagramLikeSource } from "./diagram-serialize";

type Obj = Record<string, unknown>;
type Path = (string | number)[];

/** Column / field words the form translates (`slideForm.chart.<key>`). */
export type ChartWord = "item" | "axis" | "value" | "point" | "x" | "y" | "size" | "label" | "delta" | "task" | "start" | "end"
  | "title" | "xlabel" | "ylabel" | "sizeLabel" | "center";

/** A cell: a fixed heading (`word`), or a value of the source at `path`. */
export interface ChartCell { text: string; word?: ChartWord; path?: Path; number?: boolean; optional?: boolean }
export interface ChartTable {
  /** The series a table of points belongs to; its name is a field of its own. */
  name?: ChartCell;
  /** Row 0 is the heading. */
  rows: ChartCell[][];
  /** Columns are series, so they can be added and deleted. */
  series: boolean;
}
export interface ChartTables { fields: (ChartCell & { word: ChartWord })[]; tables: ChartTable[] }
export type ChartEdit = { source: string } | { refused: "number" | "last" };

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const at = (v: unknown, path: Path): unknown => path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Obj)[k] : undefined), v);

interface Column { key: string; word: ChartWord; number?: boolean; optional?: boolean }
const num = (key: string, word: ChartWord, optional = false): Column => ({ key, word, number: true, optional });

/** Where each chart keeps its data: names × series, or a list of items with fixed columns. */
const MATRIX: Record<string, { names: string; word: ChartWord }> = {
  xychart: { names: "categories", word: "item" },
  radar: { names: "axes", word: "axis" },
};
const POINTS: Column[] = [{ key: "label", word: "point" }, num("x", "x"), num("y", "y"), num("size", "size", true)];
const ITEMS: Record<string, { list: Path; columns: Column[]; blank: Obj }> = {
  pie: { list: ["nodes"], columns: [{ key: "label", word: "item" }, num("value", "value")], blank: { label: "", value: 0 } },
  quadrant: { list: ["quadrant", "points"], columns: POINTS.slice(0, 3), blank: { label: "", x: 0.5, y: 0.5 } },
  kpi: { list: ["kpi", "cards"], columns: [{ key: "label", word: "item" }, { key: "value", word: "value" }, { key: "delta", word: "delta" }], blank: { value: "", label: "" } },
  gantt: { list: ["gantt", "tasks"], columns: [{ key: "name", word: "task" }, num("start", "start"), num("end", "end")], blank: { name: "", start: 0, end: 1 } },
};
const FIELDS: { path: (type: string) => Path; word: ChartWord }[] = [
  { path: () => ["title"], word: "title" },
  { path: (t) => [t, "xlabel"], word: "xlabel" },
  { path: (t) => [t, "ylabel"], word: "ylabel" },
  { path: (t) => [t, "sizeLabel"], word: "sizeLabel" },
  { path: (t) => [t, "center"], word: "center" },
];

function read(source: string): Obj | null {
  try {
    const raw = loadDiagramYaml(source);
    return isObj(raw) ? raw : null;
  } catch {
    return null;
  }
}

function itemRows(raw: Obj, base: Path, columns: Column[]): ChartCell[][] {
  const items = list(at(raw, base));
  const shown = columns.filter((c) => c.key !== "size" || items.some((i) => isObj(i) && i.size !== undefined));
  return [
    shown.map((c) => ({ text: "", word: c.word })),
    ...items.map((item, i) => shown.map((c) => ({ text: str(isObj(item) ? item[c.key] : undefined), path: [...base, i, c.key], number: c.number, optional: c.optional }))),
  ];
}

function tablesOf(raw: Obj): ChartTable[] {
  const type = str(raw.type);
  if (Object.hasOwn(MATRIX, type)) {
    const { names, word } = MATRIX[type];
    const series = list(at(raw, [type, "series"]));
    if (series.length === 0) return [];
    return [{
      series: true,
      rows: [
        [{ text: "", word }, ...series.map((s, j) => ({ text: str(at(s, ["name"])), path: [type, "series", j, "name"] }))],
        ...list(at(raw, [type, names])).map((name, i) => [
          { text: str(name), path: [type, names, i] },
          ...series.map((s, j) => ({ text: str(at(s, ["values", i])), path: [type, "series", j, "values", i], number: true })),
        ]),
      ],
    }];
  }
  if (type === "scatter") {
    return list(at(raw, ["scatter", "series"])).map((s, j) => ({
      series: false,
      name: { text: str(at(s, ["name"])), path: ["scatter", "series", j, "name"] },
      rows: itemRows(raw, ["scatter", "series", j, "points"], POINTS),
    }));
  }
  if (!Object.hasOwn(ITEMS, type)) return [];
  const { list: base, columns } = ITEMS[type];
  return [{ series: false, rows: itemRows(raw, base, columns) }];
}

/** The tables of a chart; null for a figure that is not a chart (or cannot be read). */
export function readChartTables(source: string): ChartTables | null {
  const raw = read(source);
  const tables = raw ? tablesOf(raw) : [];
  if (!raw || tables.length === 0) return null;
  const fields = FIELDS.flatMap(({ path, word }) => {
    const p = path(str(raw.type));
    const text = str(at(raw, p));
    return text === "" ? [] : [{ text, word, path: p }];
  });
  return { fields, tables };
}

/** What a person types for a number: full-width digits and thousands separators are fine; null = not a number. */
export function chartNumber(text: string): number | null {
  const s = text.normalize("NFKC").trim().replace(/[−–△▲]/g, "-").replace(/,/g, "");
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
}

/** Key-order-independent text of a value, to compare two parsed sources. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "undefined";
}

/** Every place in the source that spells `value`, as [from, to, quoted]. */
function* spelled(source: string, value: unknown): Generator<[number, number, boolean]> {
  if (typeof value === "number") {
    for (const m of source.matchAll(/[-+]?(?:\d[\d_]*\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)) if (Number(m[0]) === value) yield [m.index, m.index + m[0].length, false];
    return;
  }
  const text = str(value);
  for (const q of [JSON.stringify(text), `'${text.replace(/'/g, "''")}'`]) {
    for (let i = source.indexOf(q); i >= 0; i = source.indexOf(q, i + 1)) yield [i, i + q.length, true];
  }
  if (text !== "") for (let i = source.indexOf(text); i >= 0; i = source.indexOf(text, i + 1)) yield [i, i + text.length, false];
}

/** `source` with the value at `path` replaced (undefined = taken away). */
function setAt(source: string, path: Path, value: string | number | undefined): string {
  const raw = read(source);
  if (!raw) return source;
  const old = at(raw, path);
  if (old === value) return source;
  const parent = at(raw, path.slice(0, -1));
  if (!parent || typeof parent !== "object") return source;
  const key = path[path.length - 1];
  if (value === undefined) delete (parent as Obj)[key];
  else {
    if (Array.isArray(parent)) while (parent.length < Number(key)) parent.push(0); // a series shorter than the names
    (parent as Obj)[key] = value;
  }
  if (value !== undefined && (typeof old === "string" || typeof old === "number")) {
    const want = canon(raw);
    for (const [from, to, quoted] of spelled(source, old)) {
      for (const s of typeof value === "number" ? [String(value)] : quoted ? [JSON.stringify(value)] : [value, JSON.stringify(value)]) {
        const next = source.slice(0, from) + s + source.slice(to);
        const got = read(next);
        if (got && canon(got) === want) return next;
      }
    }
  }
  return dumpDiagramLikeSource(raw, source);
}

const namesIn = (raw: Obj): string[] => tablesOf(raw).flatMap((t) => [t.name, ...t.rows.map((r) => r[0]), ...(t.series ? t.rows[0] : [])].flatMap((c) => (c?.path ? [c.text] : [])));

/** Paths in `highlight` / `totals` that name `name`. */
function references(raw: Obj, name: string): Path[] {
  return ["highlight", "totals"].flatMap((key) => list(at(raw, [str(raw.type), key])).flatMap((v, i) => (str(v) === name ? [[str(raw.type), key, i]] : [])));
}

/** Change one cell (or field) of the chart. */
export function setChartCell(source: string, cell: ChartCell, text: string): ChartEdit {
  if (!cell.path) return { source };
  if (cell.number) {
    if (cell.optional && text.trim() === "") return { source: setAt(source, cell.path, undefined) };
    const value = chartNumber(text);
    return value === null ? { refused: "number" } : { source: setAt(source, cell.path, value) };
  }
  let next = setAt(source, cell.path, text);
  const raw = read(next);
  // Nothing has the old name any more: what pointed at it now points at the new one.
  if (raw && cell.text !== "" && !namesIn(raw).includes(cell.text)) for (const p of references(raw, cell.text)) next = setAt(next, p, text);
  return { source: next };
}

/** Re-dump after `change`, dropping references to names that are gone. */
function reshape(source: string, change: (raw: Obj) => void): string {
  const raw = read(source);
  if (!raw) return source;
  const before = namesIn(raw);
  change(raw);
  const gone = new Set(before.filter((n) => !namesIn(raw).includes(n)));
  const settings = raw[str(raw.type)];
  if (isObj(settings)) for (const key of ["highlight", "totals"]) {
    if (!Array.isArray(settings[key])) continue;
    settings[key] = list(settings[key]).filter((n) => !gone.has(str(n)));
    if (list(settings[key]).length === 0) delete settings[key];
  }
  return dumpDiagramLikeSource(raw, source);
}

const matrixOf = (raw: Obj) => {
  const type = str(raw.type);
  return Object.hasOwn(MATRIX, type) ? { names: list(at(raw, [type, MATRIX[type].names])), series: list(at(raw, [type, "series"])).filter(isObj) } : null;
};
function pad(series: Obj, length: number): unknown[] {
  const values = [...list(series.values)];
  while (values.length < length) values.push(0);
  series.values = values;
  return values;
}

/** A free id for a new pie slice. */
function freeId(items: unknown[]): string {
  const used = new Set(items.map((i) => str(at(i, ["id"]))));
  let n = items.length + 1;
  while (used.has(`s${n}`)) n++;
  return `s${n}`;
}

/** Add an empty row before `row` (1 = right under the heading). */
export function insertChartRow(source: string, table: number, row: number): ChartEdit {
  return { source: reshape(source, (raw) => {
    const m = matrixOf(raw);
    if (m) {
      for (const s of m.series) pad(s, m.names.length).splice(row - 1, 0, 0);
      m.names.splice(row - 1, 0, "");
      return;
    }
    const type = str(raw.type);
    const items = list(at(raw, type === "scatter" ? ["scatter", "series", table, "points"] : ITEMS[type].list));
    const bubbles = items.some((i) => isObj(i) && i.size !== undefined);
    const blank = type === "scatter" ? { label: "", x: 0, y: 0, ...(bubbles && { size: 1 }) } : type === "pie" ? { id: freeId(items), ...ITEMS.pie.blank } : { ...ITEMS[type].blank };
    items.splice(row - 1, 0, blank);
  }) };
}

export function deleteChartRow(source: string, table: number, row: number): ChartEdit {
  const rows = readChartTables(source)?.tables[table]?.rows.length ?? 0;
  if (rows <= 2) return { refused: "last" };
  return { source: reshape(source, (raw) => {
    const m = matrixOf(raw);
    if (m) {
      for (const s of m.series) pad(s, m.names.length).splice(row - 1, 1);
      m.names.splice(row - 1, 1);
      return;
    }
    const type = str(raw.type);
    list(at(raw, type === "scatter" ? ["scatter", "series", table, "points"] : ITEMS[type].list)).splice(row - 1, 1);
  }) };
}

/** Add a series before column `col` (1 = the first series), drawn like its neighbour. */
export function insertChartSeries(source: string, col: number): ChartEdit {
  return { source: reshape(source, (raw) => {
    const m = matrixOf(raw);
    const series = list(at(raw, [str(raw.type), "series"]));
    if (!m) return;
    const kind = at(series[Math.max(0, col - 2)], ["kind"]);
    series.splice(col - 1, 0, { ...(kind !== undefined && { kind }), name: "", values: m.names.map(() => 0) });
  }) };
}

export function deleteChartSeries(source: string, col: number): ChartEdit {
  if ((readChartTables(source)?.tables[0]?.rows[0].length ?? 0) <= 2) return { refused: "last" };
  return { source: reshape(source, (raw) => { list(at(raw, [str(raw.type), "series"])).splice(col - 1, 1); }) };
}
