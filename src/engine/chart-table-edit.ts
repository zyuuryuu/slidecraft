/**
 * chart-table-edit.ts — #1068: the names and numbers of a chart's YAML / JSON source as tables, and the edits of
 * those tables written back to the source.
 *
 * One changed cell changes only its characters: like diagram-text-edit, every place that spells the old value is
 * tried and a result is kept only when it reads back as exactly the intended data, so comments, number spelling and
 * settings (style, labels, center …) stay. Adding or deleting a row / column re-dumps the source. A renamed or
 * deleted item is followed by what points at it by name (`highlight`, `totals`, `growth`, `notes`, `groups`, `colors`). Pure (R2).
 */
import { loadDiagramYaml } from "./diagram-yaml";
import { dumpDiagramLikeSource } from "./diagram-serialize";

type Obj = Record<string, unknown>;
type Path = (string | number)[];

/** Column / field words the form translates (`slideForm.chart.<key>`). */
export type ChartWord = "item" | "axis" | "value" | "point" | "x" | "y" | "size" | "label" | "delta" | "task" | "start" | "end"
  | "title" | "xlabel" | "ylabel" | "ylabel2" | "sizeLabel" | "center" | "growth" | "lines" | "line" | "notes" | "at" | "note"
  | "table" | "groups" | "from" | "to" | "group" | "colors" | "name" | "color" | "phases" | "phase"
  | "xLow" | "xHigh" | "yLow" | "yHigh" | "q1" | "q2" | "q3" | "q4";

/** A cell: a fixed heading (`word`), or a value of the source at `path`. */
export interface ChartCell { text: string; word?: ChartWord; path?: Path; number?: boolean; optional?: boolean }
export interface ChartTable {
  /** #1126: what the table lists, when it is not the chart's own numbers. */
  heading?: ChartWord;
  /** The series a table of points belongs to; its name is a field of its own. */
  name?: ChartCell;
  /** Row 0 is the heading. */
  rows: ChartCell[][];
  /** Columns are series, so they can be added and deleted. */
  series: boolean;
  /** The rows are the chart's items, listed in its first table: none is added or deleted here. */
  fixedRows?: boolean;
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
  quadrant: { list: ["quadrant", "points"], columns: POINTS, blank: { label: "", x: 0.5, y: 0.5 } },
  kpi: { list: ["kpi", "cards"], columns: [{ key: "label", word: "item" }, { key: "value", word: "value" }, { key: "delta", word: "delta" }], blank: { value: "", label: "" } },
  gantt: { list: ["gantt", "tasks"], columns: [{ key: "name", word: "task" }, num("start", "start"), num("end", "end")], blank: { name: "", start: 0, end: 1 } },
};
/** Lists beside the numbers of a chart, each a table of its own after them. */
interface Beside { list: Path; heading: ChartWord; columns: Column[]; blank: Obj }
const COLORS = (type: string): Beside => ({ list: [type, "colors"], heading: "colors", columns: [{ key: "name", word: "name" }, { key: "color", word: "color" }], blank: { name: "", color: "accent1" } });
const BESIDE: Record<string, Beside[]> = {
  xychart: [
    { list: ["xychart", "lines"], heading: "lines", columns: [{ key: "label", word: "line" }, num("value", "value")], blank: { value: 0, label: "" } },
    { list: ["xychart", "groups"], heading: "groups", columns: [{ key: "from", word: "from" }, { key: "to", word: "to" }, { key: "label", word: "group" }], blank: { from: "", to: "", label: "" } },
    { list: ["xychart", "notes"], heading: "notes", columns: [{ key: "at", word: "at" }, { key: "text", word: "note" }], blank: { at: "", text: "" } },
    COLORS("xychart"),
  ],
  pie: [COLORS("pie")],
  scatter: [COLORS("scatter")],
  quadrant: [COLORS("quadrant")],
  gantt: [
    { list: ["gantt", "phases"], heading: "phases", columns: [{ key: "name", word: "phase" }, { key: "note", word: "note" }, num("start", "start"), num("end", "end")], blank: { name: "", start: 0, end: 1 } },
    COLORS("gantt"),
  ],
};
const besideOf = (raw: Obj) => (Object.hasOwn(BESIDE, str(raw.type)) ? BESIDE[str(raw.type)].filter((b) => list(at(raw, b.list)).length > 0) : []);

const FIELDS: { path: (type: string) => Path; word: ChartWord }[] = [
  { path: () => ["title"], word: "title" },
  { path: (t) => [t, "xlabel"], word: "xlabel" },
  { path: (t) => [t, "ylabel"], word: "ylabel" },
  { path: (t) => [t, "ylabel2"], word: "ylabel2" },
  { path: (t) => [t, "growth", "label"], word: "growth" },
  { path: (t) => [t, "sizeLabel"], word: "sizeLabel" },
  { path: (t) => [t, "center"], word: "center" },
  ...(["q1", "q2", "q3", "q4", "xLow", "xHigh", "yLow", "yHigh"] as const).map((word) => ({ path: (t: string) => [t, word], word })),
];

export function readSource(source: string): Obj | null {
  try {
    const raw = loadDiagramYaml(source);
    return isObj(raw) ? raw : null;
  } catch {
    return null;
  }
}

const hasSize = (items: unknown[]): boolean => items.some((i) => isObj(i) && i.size !== undefined);
const sized = (raw: Obj): boolean => hasSize(list(at(raw, ["quadrant", "points"])));

function itemRows(raw: Obj, base: Path, columns: Column[]): ChartCell[][] {
  const items = list(at(raw, base));
  const shown = columns.filter((c) => c.key !== "size" || hasSize(items));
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

/** The figures and words in line with the bars: items × columns, as the chart's numbers. */
const TABLE: Path = ["xychart", "table"];
function tableInLine(raw: Obj): ChartTable[] {
  const cols = str(raw.type) === "xychart" ? list(at(raw, TABLE)) : [];
  if (cols.length === 0) return [];
  return [{
    series: true, fixedRows: true, heading: "table",
    rows: [
      [{ text: "", word: "item" }, ...cols.map((c, j) => ({ text: str(at(c, ["name"])), path: [...TABLE, j, "name"] }))],
      ...list(at(raw, ["xychart", "categories"])).map((name, i) => [{ text: str(name) }, ...cols.map((c, j) => ({ text: str(at(c, ["values", i])), path: [...TABLE, j, "values", i] }))]),
    ],
  }];
}

/** The tables of a chart; null for a figure that is not a chart (or cannot be read). */
export function readChartTables(source: string): ChartTables | null {
  const raw = readSource(source);
  const own = raw ? tablesOf(raw) : [];
  if (!raw || own.length === 0) return null;
  const tables = [...own, ...tableInLine(raw), ...besideOf(raw).map((b): ChartTable => ({ series: false, heading: b.heading, rows: itemRows(raw, b.list, b.columns) }))];
  const fields = FIELDS.flatMap(({ path, word }) => {
    const p = path(str(raw.type));
    const text = str(at(raw, p));
    // An arrow without words says the change in %; the words can be written here.
    const offered = text !== "" || (word === "growth" && isObj(at(raw, p.slice(0, -1)))) || (word === "sizeLabel" && raw.type === "quadrant" && sized(raw));
    return !offered ? [] : [{ text, word, path: p }];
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
export function setAt(source: string, path: Path, value: unknown): string {
  const raw = readSource(source);
  if (!raw) return source;
  const old = at(raw, path);
  if (old === value) return source;
  const parent = at(raw, path.slice(0, -1));
  if (!parent || typeof parent !== "object") return source;
  const key = path[path.length - 1];
  if (value === undefined) delete (parent as Obj)[key];
  else {
    if (Array.isArray(parent)) while (parent.length < Number(key)) parent.push(path.includes("table") ? "" : 0); // a series shorter than the names
    (parent as Obj)[key] = value;
  }
  if (value !== undefined && (typeof old === "string" || typeof old === "number")) {
    const want = canon(raw);
    for (const [from, to, quoted] of spelled(source, old)) {
      for (const s of typeof value === "number" ? [String(value)] : quoted ? [JSON.stringify(value)] : [str(value), JSON.stringify(value)]) {
        const next = source.slice(0, from) + s + source.slice(to);
        const got = readSource(next);
        if (got && canon(got) === want) return next;
      }
    }
  }
  return dumpDiagramLikeSource(raw, source);
}

/** Names that are not in the first column of a table: a quadrant's, and a plan's sections and phases. */
const otherNames = (raw: Obj): string[] => [
  ...(raw.type === "quadrant" ? ["q1", "q2", "q3", "q4"].map((k) => str(at(raw, ["quadrant", k]))) : []),
  ...(raw.type === "gantt" ? [...list(at(raw, ["gantt", "tasks"])).map((t) => str(at(t, ["section"]))), ...list(at(raw, ["gantt", "phases"])).map((f) => str(at(f, ["name"])))] : []),
].filter(Boolean);
const namesIn = (raw: Obj): string[] => [...otherNames(raw), ...tablesOf(raw).flatMap((t) => [t.name, ...t.rows.map((r) => r[0]), ...(t.series ? t.rows[0] : [])].flatMap((c) => (c?.path ? [c.text] : [])))];

/** Paths that point at `name`: in `highlight` / `totals`, `growth`, `notes`, `groups` and `colors`. */
function references(raw: Obj, name: string): Path[] {
  const type = str(raw.type);
  const paths: Path[] = [
    ...["highlight", "totals"].flatMap((key) => list(at(raw, [type, key])).map((_, i) => [type, key, i])),
    ...["from", "to", "series"].map((key) => [type, "growth", key]),
    ...list(at(raw, [type, "notes"])).flatMap((_, i) => [[type, "notes", i, "at"], [type, "notes", i, "series"]]),
    ...list(at(raw, [type, "groups"])).flatMap((_, i) => [[type, "groups", i, "from"], [type, "groups", i, "to"]]),
    ...list(at(raw, [type, "colors"])).map((_, i) => [type, "colors", i, "name"]),
  ];
  return paths.filter((p) => at(raw, p) !== undefined && str(at(raw, p)) === name);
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
  const raw = readSource(next);
  // Nothing has the old name any more: what pointed at it now points at the new one.
  if (raw && cell.text !== "" && !namesIn(raw).includes(cell.text)) for (const p of references(raw, cell.text)) next = setAt(next, p, text);
  return { source: next };
}

/** Re-dump after `change`, dropping references to names that are gone. */
function reshape(source: string, change: (raw: Obj) => void): string {
  const raw = readSource(source);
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
  if (isObj(settings) && isObj(settings.growth)) for (const key of ["from", "to", "series"]) if (gone.has(str(settings.growth[key]))) delete settings.growth[key];
  for (const [key, names] of [["notes", ["at", "series"]], ["groups", ["from", "to"]], ["colors", ["name"]]] as const) {
    if (!isObj(settings) || !Array.isArray(settings[key])) continue;
    settings[key] = settings[key].filter((o) => !isObj(o) || !names.some((k) => o[k] !== undefined && gone.has(str(o[k]))));
    if (list(settings[key]).length === 0) delete settings[key];
  }
  return dumpDiagramLikeSource(raw, source);
}

const matrixOf = (raw: Obj) => {
  const type = str(raw.type);
  return Object.hasOwn(MATRIX, type) ? { names: list(at(raw, [type, MATRIX[type].names])), series: list(at(raw, [type, "series"])).filter(isObj) } : null;
};
function pad(series: Obj, length: number, blank: unknown = 0): unknown[] {
  const values = [...list(series.values)];
  while (values.length < length) values.push(blank);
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

/** The list table `table` shows, when it is one beside the numbers. */
const besideAt = (raw: Obj, table: number) => besideOf(raw)[table - tablesOf(raw).length - tableInLine(raw).length];
/** Whether `table` is the one in line with the bars. */
const isInLine = (raw: Obj, table: number) => table === tablesOf(raw).length && tableInLine(raw).length > 0;
/** The cells in line with the items, one list per column. */
const inLine = (raw: Obj, length: number) => (str(raw.type) === "xychart" ? list(at(raw, TABLE)).filter(isObj).map((c) => pad(c, length, "")) : []);

/** Add an empty row before `row` (1 = right under the heading). */
export function insertChartRow(source: string, table: number, row: number): ChartEdit {
  return { source: reshape(source, (raw) => {
    const beside = besideAt(raw, table);
    if (beside) {
      list(at(raw, beside.list)).splice(row - 1, 0, { ...beside.blank });
      return;
    }
    const m = matrixOf(raw);
    if (m) {
      for (const s of m.series) pad(s, m.names.length).splice(row - 1, 0, 0);
      for (const cells of inLine(raw, m.names.length)) cells.splice(row - 1, 0, "");
      m.names.splice(row - 1, 0, "");
      return;
    }
    const type = str(raw.type);
    const items = list(at(raw, type === "scatter" ? ["scatter", "series", table, "points"] : ITEMS[type].list));
    const bubbles = hasSize(items);
    const blank = type === "scatter" ? { label: "", x: 0, y: 0, ...(bubbles && { size: 1 }) } : type === "pie" ? { id: freeId(items), ...ITEMS.pie.blank } : { ...ITEMS[type].blank, ...(type === "quadrant" && bubbles && { size: 1 }) };
    items.splice(row - 1, 0, blank);
  }) };
}

export function deleteChartRow(source: string, table: number, row: number): ChartEdit {
  const rows = readChartTables(source)?.tables[table]?.rows.length ?? 0;
  const now = readSource(source);
  const beside = now && besideAt(now, table);
  if (rows <= 2 && !beside) return { refused: "last" };
  return { source: reshape(source, (raw) => {
    if (beside) {
      const items = list(at(raw, beside.list));
      items.splice(row - 1, 1);
      if (items.length === 0) delete (at(raw, beside.list.slice(0, -1)) as Obj)[beside.list[beside.list.length - 1]]; // the last target line or note may go
      return;
    }
    const m = matrixOf(raw);
    if (m) {
      for (const s of m.series) pad(s, m.names.length).splice(row - 1, 1);
      for (const cells of inLine(raw, m.names.length)) cells.splice(row - 1, 1);
      m.names.splice(row - 1, 1);
      return;
    }
    const type = str(raw.type);
    list(at(raw, type === "scatter" ? ["scatter", "series", table, "points"] : ITEMS[type].list)).splice(row - 1, 1);
  }) };
}

/** Add a series before column `col` (1 = the first series), drawn like its neighbour; in the table in line with the
 *  bars, a column. */
export function insertChartSeries(source: string, col: number, table = 0): ChartEdit {
  return { source: reshape(source, (raw) => {
    const m = matrixOf(raw);
    if (!m) return;
    if (isInLine(raw, table)) {
      list(at(raw, TABLE)).splice(col - 1, 0, { name: "", values: m.names.map(() => "") });
      return;
    }
    const series = list(at(raw, [str(raw.type), "series"]));
    const kind = at(series[Math.max(0, col - 2)], ["kind"]);
    series.splice(col - 1, 0, { ...(kind !== undefined && { kind }), name: "", values: m.names.map(() => 0) });
  }) };
}

export function deleteChartSeries(source: string, col: number, table = 0): ChartEdit {
  const now = readSource(source);
  const inLineTable = !!now && isInLine(now, table);
  if (!inLineTable && (readChartTables(source)?.tables[0]?.rows[0].length ?? 0) <= 2) return { refused: "last" };
  return { source: reshape(source, (raw) => {
    const cols = list(at(raw, inLineTable ? TABLE : [str(raw.type), "series"]));
    cols.splice(col - 1, 1);
    if (inLineTable && cols.length === 0) delete (raw.xychart as Obj).table; // the last column may go
  }) };
}
