/**
 * TableGrid.tsx — the slide form's table as a grid of cells (#989): type in a cell, select one or (Shift + click) a
 * range. Merged cells are drawn merged and marked cells are outlined in red, both read by the engine's own
 * readers (tableGrid / markCellRange), so the grid shows what the slide shows.
 */
import { useTranslation } from "react-i18next";
import type { TableBlock } from "../../engine/slide-schema";
import { tableGrid, isAnchor, type TableCell } from "../../engine/table-merge";
import { markCellRange, rangesMeet, wholeCells, type CellRange } from "../../engine/table-marks";
import { isImeKey } from "../ime";
import { useDraft } from "./use-draft";

const areaOf = (cell: TableCell): CellRange => ({ r1: cell.r, c1: cell.c, r2: cell.r + cell.rowSpan - 1, c2: cell.c + cell.colSpan - 1 });

/** The red outline of a marked range on one of its cells: only the range's outer edges. */
function MarkEdge({ range, cell, round }: { range: CellRange; cell: CellRange; round: boolean }) {
  const top = cell.r1 <= range.r1, bottom = cell.r2 >= range.r2, left = cell.c1 <= range.c1, right = cell.c2 >= range.c2;
  const px = (on: boolean) => (on ? 2 : 0);
  const corner = (on: boolean) => (on ? (round ? 14 : 3) : 0);
  return (
    <div
      aria-hidden
      data-mark-edge=""
      className="absolute inset-0 pointer-events-none border-danger"
      style={{
        borderStyle: "solid", borderWidth: `${px(top)}px ${px(right)}px ${px(bottom)}px ${px(left)}px`,
        borderRadius: `${corner(top && left)}px ${corner(top && right)}px ${corner(bottom && right)}px ${corner(bottom && left)}px`,
      }}
    />
  );
}

interface TableGridProps {
  table: TableBlock;
  selected: CellRange | null;
  onSelect: (range: CellRange) => void;
  /** Returns the text the table now holds, or null when it was refused. */
  onCell: (row: number, col: number, text: string) => string | null;
  /** Cells whose text is a heading of the form itself, not of the table (a chart's "Value"). */
  fixed?: (row: number, col: number) => boolean;
}

function CellInput({ cell, header, fixed, onText, onFocus, onShift }: { cell: TableCell; header: boolean; fixed?: boolean; onText: (text: string) => string | null; onFocus: () => void; onShift: () => void }) {
  const { t } = useTranslation();
  const draft = useDraft(cell.text, onText);
  return (
    <div className="relative">
      {/* Same text, invisible: it gives the cell its size, so the input over it needs no measuring. */}
      <div aria-hidden className={`invisible whitespace-pre-wrap break-words px-1.5 py-1 text-xs min-w-16 max-w-52 min-h-6 ${header ? "font-semibold" : ""}`}>{draft.text || " "}</div>
      <textarea
        data-cell={`${cell.r},${cell.c}`}
        aria-label={t("slideForm.table.cell", { row: cell.r + 1, col: cell.c + 1 })}
        rows={1}
        readOnly={fixed}
        value={draft.text}
        onChange={(e) => draft.onText(cell.text.includes("\n") ? e.target.value : e.target.value.replace(/[\r\n]+/g, " "))}
        onFocus={onFocus}
        onBlur={draft.reset}
        onPointerDown={(e) => {
          if (!e.shiftKey) return;
          e.preventDefault();
          onShift();
        }}
        onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }} // keep the focus (and the text selection) where it is
        onKeyDown={(e) => {
          if (e.key !== "Enter" || isImeKey(e.nativeEvent)) return;
          e.preventDefault(); // a cell is one line: Enter goes to the cell below
          e.currentTarget.closest("table")?.querySelector<HTMLElement>(`[data-cell="${cell.r + cell.rowSpan},${cell.c}"]`)?.focus();
        }}
        className={`absolute inset-0 w-full h-full px-1.5 py-1 bg-transparent text-xs resize-none overflow-hidden break-words outline-none ${fixed ? "text-muted" : "text-fg"} ${header ? "font-semibold" : ""}`}
      />
    </div>
  );
}

export default function TableGrid({ table, selected, onSelect, onCell, fixed }: TableGridProps) {
  const grid = tableGrid(table.rows, table.header);
  const marks = (table.marks ?? []).flatMap((mark) => {
    const range = markCellRange(table, mark);
    return range ? [{ range, round: mark.shape === "circle" }] : [];
  });
  return (
    <div className="overflow-x-auto">
      <table className="border-collapse">
        <tbody>
          {grid.at.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => {
                if (!isAnchor(cell, r, c)) return null;
                const area = areaOf(cell);
                const on = selected && rangesMeet(selected, area);
                const header = r < grid.headerRows;
                return (
                  <td key={c} rowSpan={cell.rowSpan} colSpan={cell.colSpan} data-selected={on || undefined} className={`relative p-0 align-middle border border-edge ${on ? "bg-accent/20" : header ? "bg-surface" : "bg-field"}`}>
                    <CellInput
                      cell={cell}
                      header={header}
                      fixed={fixed?.(r, c)}
                      onText={(text) => onCell(r, c, text)}
                      onFocus={() => onSelect(area)}
                      onShift={() => {
                        const from = selected ?? area;
                        onSelect(wholeCells(table, { r1: Math.min(from.r1, area.r1), c1: Math.min(from.c1, area.c1), r2: Math.max(from.r2, area.r2), c2: Math.max(from.c2, area.c2) }));
                      }}
                    />
                    {marks.map((m, i) => rangesMeet(m.range, area) && <MarkEdge key={i} range={m.range} cell={area} round={m.round} />)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
