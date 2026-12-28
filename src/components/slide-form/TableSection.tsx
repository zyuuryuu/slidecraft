/**
 * TableSection.tsx — the slide form's tables (#989): each one as a grid (TableGrid) with a bar for the selected cells
 * (add / delete rows and columns, unmerge, red circle / box, alignment, highlight) and the lists of its marks and highlights. The edits are
 * engine/table-edit's, which keep merged cells and marks on their cells.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FigureMark, SlideIR, TableBlock } from "../../engine/slide-schema";
import { inlinePlainText } from "../../engine/md-inline";
import { updateFigure } from "../../engine/slide-figure-edit";
import { withMarks } from "../../engine/figure-mark-edit";
import {
  setTableCell, insertTableRow, insertTableColumn, deleteTableRows, deleteTableColumns, splitTableCell, type TableEdit, type TableRefusal,
} from "../../engine/table-edit";
import { markCellRange, pointAt, rangesMeet, sameRange, wholeCells, type CellRange } from "../../engine/table-marks";
import { tableGrid } from "../../engine/table-merge";
import { figureSummary, figuresOf } from "./figure-summary";
import { FORM_BTN, FORM_LABEL } from "./form-styles";
import MarkList, { AddMarkButtons } from "./MarkList";
import type { SectionProps } from "./section";
import TableGrid from "./TableGrid";
import { HighlightList, TableLookButtons } from "./TableLooks";

/** `group` = the word written before a run of buttons ("Row"), so each one has a full name of its own. */
function Btn({ group, label, disabled, onClick }: { group?: string; label: string; disabled?: boolean; onClick: () => void }) {
  const name = group && `${group}: ${label}`;
  return <button type="button" disabled={disabled} title={name} aria-label={name} onClick={onClick} className={FORM_BTN}>{label}</button>;
}

function TableField({ slide, figure, table, themeColors, onChange }: { slide: SlideIR; figure: number; table: TableBlock & { kind: "table" }; themeColors?: Record<string, string>; onChange: SectionProps["onChange"] }) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<CellRange | null>(null);
  const [refused, setRefused] = useState<TableRefusal | null>(null);
  const grid = tableGrid(table.rows, table.header);
  const size = { rows: grid.at.length, cols: grid.at[0].length };
  // The table can shrink from elsewhere (undo, the AI): a selection outside it is no selection.
  const sel = picked && picked.r2 < size.rows && picked.c2 < size.cols ? picked : null;
  const marks = table.marks ?? [];

  const write = (next: TableBlock) => onChange(updateFigure(slide, figure, { ...next, kind: "table" }));
  const apply = (edit: TableEdit): TableBlock | null => {
    setRefused("refused" in edit ? edit.refused : null);
    if ("refused" in edit) return null;
    write(edit.table);
    return edit.table;
  };
  /** A change of rows / columns, then go to the cell at (row, col) of the new table. */
  const reshape = (edit: TableEdit, row: number, col: number) => {
    const next = apply(edit);
    if (!next) return;
    const at = tableGrid(next.rows, next.header).at;
    const cell = at[Math.min(row, at.length - 1)][Math.min(col, at[0].length - 1)];
    setPicked(wholeCells(next, { r1: cell.r, c1: cell.c, r2: cell.r, c2: cell.c }));
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-cell="${cell.r},${cell.c}"]`)?.focus());
  };
  const onCell = (row: number, col: number, text: string): string | null => {
    const edit = setTableCell(table, row, col, text);
    if ("table" in edit && edit.table.rows[row][col] === table.rows[row][col]) { setRefused(null); return table.rows[row][col]; }
    return apply(edit)?.rows[row][col] ?? null;
  };

  const setMarks = (next: readonly FigureMark[]) => write(withMarks(table, next));
  const rangeOf = (m: FigureMark) => markCellRange(table, m) ?? null;
  const addMark = (shape: FigureMark["shape"]) => {
    if (!sel) return;
    const one = grid.at[sel.r1][sel.c1];
    const target = sameRange(wholeCells(table, { r1: one.r, c1: one.c, r2: one.r, c2: one.c }), sel) ? { r1: one.r, c1: one.c, r2: one.r, c2: one.c } : sel; // one (merged) cell is named by its first position
    const same = marks.findIndex((m) => { const r = rangeOf(m); return r !== null && sameRange(r, target); });
    setMarks(same >= 0 ? marks.map((m, i) => (i === same ? { ...m, shape } : m)) : [...marks, pointAt({ shape }, target)]);
  };
  const hits = (m: FigureMark) => { const r = rangeOf(m); return !!sel && !!r && rangesMeet(r, sel); };
  const inTable = (r: CellRange) => r.r2 < size.rows && r.c2 < size.cols;

  const where = (r: number, c: number) => t("slideForm.table.cell", { row: r + 1, col: c + 1 });
  const describe = (r: CellRange) =>
    r.r1 === r.r2 && r.c1 === r.c2
      ? t("slideForm.marks.cellNamed", { cell: where(r.r1, r.c1), text: inlinePlainText(grid.at[r.r1][r.c1].text) })
      : t("slideForm.marks.cells", { from: where(r.r1, r.c1), to: where(r.r2, r.c2) });

  const merged = sel && grid.at.slice(sel.r1, sel.r2 + 1).flatMap((row) => row.slice(sel.c1, sel.c2 + 1)).find((c) => c.rowSpan > 1 || c.colSpan > 1);
  const [rowWord, colWord] = [t("slideForm.table.row"), t("slideForm.table.column")];

  return (
    <div ref={root} data-notation="table" data-figure={figure} data-form="edit" className="border border-edge rounded p-2 flex flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <span className={FORM_LABEL}>{t("slideEditor.figureKind.table")}</span>
        <span className="text-[11px] text-faint">{figureSummary(table, t)}</span>
      </div>
      <TableGrid table={table} selected={sel} onSelect={setPicked} onCell={onCell} />
      {refused && <div role="alert" className="text-xs text-danger-soft">{t(`slideForm.table.refused.${refused}`)}</div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-faint">
        <span className="flex items-center gap-1">
          {rowWord}
          <Btn group={rowWord} label={t("slideForm.table.above")} disabled={!sel || sel.r1 === 0} onClick={() => sel && reshape(insertTableRow(table, sel.r1), sel.r1, sel.c1)} />
          <Btn group={rowWord} label={t("slideForm.table.below")} disabled={!sel} onClick={() => sel && reshape(insertTableRow(table, sel.r2 + 1), sel.r2 + 1, sel.c1)} />
          <Btn group={rowWord} label={t("slideForm.table.delete")} disabled={!sel || sel.r1 === 0} onClick={() => sel && reshape(deleteTableRows(table, sel.r1, sel.r2), sel.r1, sel.c1)} />
        </span>
        <span className="flex items-center gap-1">
          {colWord}
          <Btn group={colWord} label={t("slideForm.table.left")} disabled={!sel} onClick={() => sel && reshape(insertTableColumn(table, sel.c1), sel.r1, sel.c1)} />
          <Btn group={colWord} label={t("slideForm.table.right")} disabled={!sel} onClick={() => sel && reshape(insertTableColumn(table, sel.c2 + 1), sel.r1, sel.c2 + 1)} />
          <Btn group={colWord} label={t("slideForm.table.delete")} disabled={!sel} onClick={() => sel && reshape(deleteTableColumns(table, sel.c1, sel.c2), sel.r1, sel.c1)} />
        </span>
        {merged && <Btn label={t("slideForm.table.split")} onClick={() => reshape(splitTableCell(table, merged.r, merged.c), merged.r, merged.c)} />}
        <span className="flex items-center gap-1">
          <AddMarkButtons disabled={!sel} onAdd={addMark} />
          {marks.length > 0 && <Btn label={t("slideForm.marks.clear")} disabled={!marks.some(hits)} onClick={() => setMarks(marks.filter((m) => !hits(m)))} />}
        </span>
        <TableLookButtons table={table} selected={sel} onTable={write} />
      </div>
      {!sel && <div className="text-[11px] text-faint">{t("slideForm.table.hint")}</div>}
      <HighlightList figure={figure} table={table} themeColors={themeColors} onTable={write} onSelect={setPicked} describe={describe} />
      <MarkList
        figure={figure}
        marks={marks}
        onMarks={setMarks}
        target={(mark, set) => {
          const r = rangeOf(mark);
          return (
            <>
              {r && inTable(r)
                ? <button type="button" onClick={() => setPicked(wholeCells(table, r))} className="text-fg2 underline decoration-dotted max-w-60 truncate">{describe(r)}</button>
                : mark.x !== undefined
                  ? <span className="text-faint">{`${mark.x}% ${mark.y}% ${mark.w}% ${mark.h}%`}</span>
                  : <span className="text-danger-soft">{t("slideForm.marks.missing")}</span>}
              {sel && !(r && sameRange(wholeCells(table, r), sel)) && <Btn label={t("slideForm.marks.moveHere")} onClick={() => set(pointAt(mark, sel))} />}
            </>
          );
        }}
      />
    </div>
  );
}

export default function TableSection({ slide, context, onChange }: SectionProps) {
  return (
    <>
      {figuresOf(slide, "table").map(({ figure, block }) =>
        block.kind === "table" && <TableField key={figure} slide={slide} figure={figure} table={block} themeColors={context?.themeColors} onChange={onChange} />)}
    </>
  );
}
