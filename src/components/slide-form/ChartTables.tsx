/**
 * ChartTables.tsx — #1068: the slide form's charts: the titles that are written, and the names and numbers as a grid
 * (TableGrid, the same one as for tables) with buttons to add / delete items and series. The edits are
 * engine/chart-table-edit's, which change only what was typed.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  deleteChartRow, deleteChartSeries, insertChartRow, insertChartSeries, readChartTables, setChartCell,
  type ChartCell, type ChartEdit, type ChartTable, type ChartTables as Tables,
} from "../../engine/chart-table-edit";
import {
  addLookList, readPlanLook, readQuadrantLook, setPlanLook, setQuadrantLit, setQuadrantSizes, type LookList,
} from "../../engine/chart-look-edit";
import type { CellRange } from "../../engine/table-marks";
import FieldTextarea, { INPUT } from "./FieldTextarea";
import { FORM_INPUT, FORM_LABEL } from "./form-styles";
import GroupButton from "./GroupButton";
import TableGrid from "./TableGrid";

/** Drawn as the lines that are written: these fields take a line break (#1302). */
const LINES = new Set(["title", "center"]);

type Refusal = Extract<ChartEdit, { refused: string }>["refused"];

function Grid({ source, table, index, onSource }: { source: string; table: ChartTable; index: number; onSource: (source: string) => void }) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<CellRange | null>(null);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const [rows, cols] = [table.rows.length, table.rows[0].length];
  // The chart can shrink from elsewhere (undo, the AI): a selection outside it is no selection.
  const sel = picked && picked.r2 < rows && picked.c2 < cols ? picked : null;
  const textOf = (c: ChartCell) => (c.word ? t(`slideForm.chart.${c.word}`) : c.text);

  const apply = (edit: ChartEdit): string | null => {
    setRefused("refused" in edit ? edit.refused : null);
    if ("refused" in edit) return null;
    if (edit.source !== source) onSource(edit.source);
    return edit.source;
  };
  const reshape = (edit: ChartEdit, r: number, c: number) => {
    const next = apply(edit);
    const now = next === null ? undefined : readChartTables(next)?.tables[index];
    if (!now) return;
    const [row, col] = [Math.min(r, now.rows.length - 1), Math.min(c, now.rows[0].length - 1)];
    setPicked({ r1: row, c1: col, r2: row, c2: col });
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-cell="${row},${col}"]`)?.focus());
  };
  const [rowWord, seriesWord] = [t("slideForm.chart.row"), t(table.fixedRows ? "slideForm.table.column" : "slideForm.chart.series")];

  return (
    <div ref={root} className="flex flex-col gap-2">
      {table.heading && <span className="text-[11px] text-muted">{t(`slideForm.chart.${table.heading}`)}</span>}
      {table.name && (table.name.text !== "" || index > 0) && (
        <label className="flex items-center gap-2 text-[11px] text-muted">
          <span className="shrink-0">{t("slideForm.chart.seriesName")}</span>
          <input type="text" value={table.name.text} onChange={(e) => apply(setChartCell(source, table.name!, e.target.value))} className={INPUT} />
        </label>
      )}
      <TableGrid
        table={{ rows: table.rows.map((r) => r.map(textOf)), header: true, placeholderIdx: "" }}
        selected={sel}
        onSelect={setPicked}
        fixed={(r, c) => !table.rows[r]?.[c]?.path}
        onCell={(r, c, text) => {
          const next = apply(setChartCell(source, table.rows[r][c], text));
          return next === null ? null : readChartTables(next)?.tables[index]?.rows[r]?.[c]?.text ?? null;
        }}
      />
      {refused && <div role="alert" className="text-xs text-danger-soft">{t(`slideForm.chart.refused.${refused}`)}</div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-faint">
        {!table.fixedRows && <span className="flex items-center gap-1">
          {rowWord}
          <GroupButton group={rowWord} label={t("slideForm.table.above")} disabled={!sel || sel.r1 === 0} onClick={() => sel && reshape(insertChartRow(source, index, sel.r1), sel.r1, sel.c1)} />
          <GroupButton group={rowWord} label={t("slideForm.table.below")} disabled={false} onClick={() => { const at = sel ? sel.r1 + 1 : rows; reshape(insertChartRow(source, index, at), at, 0); }} />
          <GroupButton group={rowWord} label={t("slideForm.table.delete")} disabled={!sel || sel.r1 === 0} onClick={() => sel && reshape(deleteChartRow(source, index, sel.r1), sel.r1, sel.c1)} />
        </span>}
        {table.series && (
          <span className="flex items-center gap-1">
            {seriesWord}
            <GroupButton group={seriesWord} label={t("slideForm.table.right")} disabled={false} onClick={() => { const at = sel ? sel.c1 + 1 : cols; reshape(insertChartSeries(source, at, index), 0, at); }} />
            <GroupButton group={seriesWord} label={t("slideForm.table.delete")} disabled={!sel || sel.c1 === 0} onClick={() => sel && reshape(deleteChartSeries(source, sel.c1, index), sel.r1, sel.c1)} />
          </span>
        )}
      </div>
    </div>
  );
}

/** #1215: a gantt chart's look: the names inside the bars, and then the month its years start with. */
function PlanLookFields({ source, onSource }: { source: string; onSource: (source: string) => void }) {
  const { t } = useTranslation();
  const look = readPlanLook(source);
  if (!look) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted">
      <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={look.roadmap} onChange={(e) => onSource(setPlanLook(source, { ...look, roadmap: e.target.checked }))} />
        {t("slideForm.chart.namesInBars")}
      </label>
      {look.roadmap && (
        <label className="flex items-center gap-1.5">
          {t("slideForm.chart.yearStart")}
          <select value={look.yearStart} onChange={(e) => onSource(setPlanLook(source, { ...look, yearStart: Number(e.target.value) }))} className={FORM_INPUT}>
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{t("slideForm.chart.month", { month: i + 1 })}</option>)}
          </select>
        </label>
      )}
      <AddLists source={source} lists={look.canAdd} onSource={onSource} />
    </div>
  );
}

/** Buttons for the lists that are not written yet; once there, each is a table below. */
function AddLists({ source, lists, onSource }: { source: string; lists: LookList[]; onSource: (source: string) => void }) {
  const { t } = useTranslation();
  const group = t("slideForm.chart.label");
  return lists.map((k) => <GroupButton key={k} group={group} label={t(`slideForm.chart.add.${k}`)} disabled={false} onClick={() => onSource(addLookList(source, k))} />);
}

/** A 2x2 figure's look: circles of a size, and the quadrants that are filled. */
function QuadrantLookFields({ source, onSource }: { source: string; onSource: (source: string) => void }) {
  const { t } = useTranslation();
  const look = readQuadrantLook(source);
  if (!look) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted">
      <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={look.sizes} onChange={(e) => onSource(setQuadrantSizes(source, e.target.checked))} />
        {t("slideForm.chart.useSizes")}
      </label>
      {look.areas.length > 0 && (
        <span role="group" aria-label={t("slideForm.chart.fillArea")} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {t("slideForm.chart.fillArea")}
          {look.areas.map((a) => (
            <label key={a.name} className="flex items-center gap-1.5">
              <input type="checkbox" checked={a.lit} onChange={(e) => onSource(setQuadrantLit(source, a.name, e.target.checked))} />
              {a.name}
            </label>
          ))}
        </span>
      )}
      <AddLists source={source} lists={look.canAdd} onSource={onSource} />
    </div>
  );
}

export default function ChartTables({ source, chart, onSource }: { source: string; chart: Tables; onSource: (source: string) => void }) {
  const { t } = useTranslation();
  // A field emptied while typing stays on screen: it is only offered when written, and would vanish under the caret.
  const [kept, setKept] = useState<Tables["fields"]>([]);
  const fields = [...chart.fields, ...kept.filter((k) => !chart.fields.some((f) => f.word === k.word)).map((k) => ({ ...k, text: "" }))];
  // A one-line box drops the line breaks of what it holds, so a text that has one is never shown in it (#1302). Kept while
  // the form is open: the box must not be replaced under the caret when the break is deleted.
  const [broken] = useState(() => new Set(chart.fields.filter((f) => f.text.includes("\n")).map((f) => f.word)));
  const edit = (f: Tables["fields"][number], text: string) => {
    setKept(fields);
    const done = setChartCell(source, f, text);
    if ("source" in done) onSource(done.source);
  };
  return (
    <div className="border border-edge rounded p-2 flex flex-col gap-2">
      <span className={FORM_LABEL}>{t("slideForm.chart.label")}</span>
      {fields.map((f) => (
        <label key={f.word} className="flex items-center gap-2 text-[11px] text-muted">
          <span className="shrink-0 w-20">{t(`slideForm.chart.${f.word}`)}</span>
          {LINES.has(f.word) || broken.has(f.word) || f.text.includes("\n")
            ? <FieldTextarea label={t(`slideForm.chart.${f.word}`)} text={f.text} onText={(text) => edit(f, text)} />
            : <input type="text" value={f.text} onChange={(e) => edit(f, e.target.value)} className={INPUT} />}
        </label>
      ))}
      <PlanLookFields source={source} onSource={onSource} />
      <QuadrantLookFields source={source} onSource={onSource} />
      {chart.tables.map((table, i) => <Grid key={i} source={source} table={table} index={i} onSource={onSource} />)}
    </div>
  );
}
