/**
 * TableLooks.tsx — the slide form's column alignment and highlights of one table (ADR-0050): buttons for the selected
 * cells, and the list of what is highlighted, each with its theme colour. The edits are engine/table-edit's.
 */
import { useTranslation } from "react-i18next";
import type { TableBlock, TableHighlight } from "../../engine/slide-schema";
import type { ColumnAlign } from "../../engine/md-table";
import { alignTableColumns, columnAligns, withHighlights } from "../../engine/table-edit";
import { ACCENTS, highlightRange } from "../../engine/table-highlight";
import { pointAt, sameRange, wholeCells, type CellRange } from "../../engine/table-marks";
import { FORM_BTN } from "./form-styles";

const ALIGNS: readonly ColumnAlign[] = ["auto", "left", "center", "right"];

interface ButtonsProps {
  table: TableBlock;
  selected: CellRange | null;
  onTable: (next: TableBlock) => void;
}

/** What a button highlights: the selected columns / rows one by one, or the selected cells. */
function targets(kind: "column" | "row" | "cell", sel: CellRange): TableHighlight[] {
  const span = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i + 1);
  if (kind === "column") return span(sel.c1, sel.c2).map((col) => ({ col }));
  if (kind === "row") return span(sel.r1, sel.r2).map((row) => ({ row }));
  return [{ cell: pointAt({ shape: "rect" }, sel).cell }];
}

/** The buttons for the selected cells. */
export function TableLookButtons({ table, selected: sel, onTable }: ButtonsProps) {
  const { t } = useTranslation();
  const aligns = sel ? columnAligns(table).slice(sel.c1, sel.c2 + 1) : [];
  const highlights = table.highlights ?? [];
  const add = (kind: "column" | "row" | "cell") => {
    if (!sel) return;
    // The same place is not listed twice.
    const same = (h: TableHighlight) => highlights.some((x) => {
      const [a, b] = [highlightRange(table, x), highlightRange(table, h)];
      return (x.col !== undefined) === (h.col !== undefined) && (x.row !== undefined) === (h.row !== undefined) && !!a && !!b && sameRange(a, b);
    });
    const next = targets(kind, sel).filter((h) => !same(h));
    if (next.length > 0) onTable(withHighlights(table, [...highlights, ...next]));
  };
  return (
    <>
      <span role="group" aria-label={t("slideForm.table.align.label")} className="flex items-center gap-1">
        {t("slideForm.table.align.label")}
        {ALIGNS.map((a) => {
          const on = aligns.length > 0 && aligns.every((x) => x === a);
          return (
            <button
              key={a} type="button" disabled={!sel} aria-pressed={on} title={a === "auto" ? t("slideForm.table.align.autoHint") : undefined}
              onClick={() => { if (sel && !on) onTable(alignTableColumns(table, sel.c1, sel.c2, a)); }}
              className={`${FORM_BTN} ${on ? "border-accent text-fg" : ""}`}
            >
              {t(`slideForm.table.align.${a}`)}
            </button>
          );
        })}
      </span>
      <span role="group" aria-label={t("slideForm.table.highlight.label")} className="flex items-center gap-1">
        {t("slideForm.table.highlight.label")}
        {(["column", "row", "cell"] as const).map((kind) => (
          <button key={kind} type="button" disabled={!sel} onClick={() => add(kind)} className={FORM_BTN}>{t(`slideForm.table.highlight.${kind}`)}</button>
        ))}
      </span>
    </>
  );
}

interface ListProps {
  figure: number;
  table: TableBlock;
  themeColors?: Record<string, string>;
  onTable: (next: TableBlock) => void;
  /** Select the highlighted cells in the grid. */
  onSelect: (range: CellRange) => void;
  /** The words for a range of cells. */
  describe: (range: CellRange) => string;
}

export function HighlightList({ figure, table, themeColors, onTable, onSelect, describe }: ListProps) {
  const { t } = useTranslation();
  const highlights = table.highlights ?? [];
  if (highlights.length === 0) return null;
  const cols = Math.max(1, ...table.rows.map((r) => r.length));
  const set = (i: number, h: TableHighlight) => onTable(withHighlights(table, highlights.map((x, k) => (k === i ? h : x))));
  return (
    <ul data-notation="highlight" data-figure={figure} data-form="edit" aria-label={t("slideForm.table.highlight.list")} className="flex flex-col gap-1.5">
      {highlights.map((h, i) => {
        const r = highlightRange(table, h);
        const inside = r && r.r2 < table.rows.length && r.c2 < cols;
        const name = h.col !== undefined ? t("slideForm.table.highlight.columnN", { n: h.col })
          : h.row !== undefined ? t("slideForm.table.highlight.rowN", { n: h.row }) : inside ? describe(r) : "";
        const now = h.color ?? "accent1";
        return (
          <li key={i} data-highlight={i} className="flex flex-wrap items-center gap-1.5 text-xs text-fg2">
            {inside
              ? <button type="button" onClick={() => onSelect(wholeCells(table, r))} className="text-fg2 underline decoration-dotted max-w-60 truncate">{name}</button>
              : <span className="text-danger-soft">{name} {t("slideForm.marks.missing")}</span>}
            <span role="group" aria-label={t("slideForm.table.highlight.color")} className="flex items-center gap-1">
              {ACCENTS.map((a) => {
                const label = t(`slideForm.layoutLook.colors.${a}`);
                return (
                  <button
                    key={a} type="button" title={label} aria-label={label} aria-pressed={a === now}
                    onClick={() => { if (a !== now) set(i, { ...h, color: a }); }}
                    className={`grid place-items-center size-6 rounded border ${a === now ? "border-accent ring-1 ring-accent" : "border-edge hover:border-accent/60"}`}
                  >
                    {themeColors?.[a]
                      ? <span className="inline-block size-3.5 rounded-full border border-edge" style={{ background: `#${themeColors[a]}` }} />
                      : <span className="text-[10px]">{a.slice(-1)}</span>}
                  </button>
                );
              })}
            </span>
            <button type="button" title={t("slideForm.table.highlight.delete")} aria-label={t("slideForm.table.highlight.delete")} onClick={() => onTable(withHighlights(table, highlights.filter((_, k) => k !== i)))} className={`${FORM_BTN} hover:bg-danger hover:text-on-accent`}>🗑</button>
          </li>
        );
      })}
    </ul>
  );
}
