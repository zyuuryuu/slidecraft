/**
 * TableLooks.tsx — the slide form's column alignment, highlights (ADR-0050), and shades, bars and ratings (ADR-0052) of
 * one table: buttons for the selected cells, and the list of what is highlighted, each with its theme colour. The edits are engine/table-edit's.
 */
import { useTranslation } from "react-i18next";
import type { TableBlock, TableHighlight } from "../../engine/slide-schema";
import type { ColumnAlign } from "../../engine/md-table";
import { alignTableColumns, columnAligns, rateCells, withHighlights } from "../../engine/table-edit";
import { ACCENTS, canJudge, emphasisColor, highlightRange, saysOpinions, valueCells, valueColor } from "../../engine/table-highlight";
import { pointAt, sameRange, wholeCells, type CellRange } from "../../engine/table-marks";
import { CHANGE_DOWN, CHANGE_UP, tableHeaderColors } from "../../engine/table-colors";
import { areChanges, RATING_GLYPHS } from "../../engine/table-values";
import { RatingIcon } from "../rating-circle";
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

/** What a value button covers: the columns of the selected cells of one row (each on its own scale), or the selected cells together. */
function valueTargets(style: "scale" | "bar", sel: CellRange): TableHighlight[] {
  const at = sel.r1 === sel.r2 ? targets("column", sel) : targets("cell", sel);
  return at.map((h) => ({ ...h, style }));
}

/** The buttons for the selected cells. */
export function TableLookButtons({ table, selected: sel, onTable }: ButtonsProps) {
  const { t } = useTranslation();
  const aligns = sel ? columnAligns(table).slice(sel.c1, sel.c2 + 1) : [];
  const highlights = table.highlights ?? [];
  const readable = (hs: TableHighlight[]) => hs.filter((h) => valueCells(table, h).some((c) => c.value !== undefined));
  const add = (hs: TableHighlight[]) => {
    // The same place is not listed twice.
    const same = (h: TableHighlight) => highlights.some((x) => {
      const [a, b] = [highlightRange(table, x), highlightRange(table, h)];
      return x.style === h.style && (x.col !== undefined) === (h.col !== undefined) && (x.row !== undefined) === (h.row !== undefined) && !!a && !!b && sameRange(a, b);
    });
    const next = hs.filter((h) => !same(h));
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
              className={`${FORM_BTN} ${on ? "ring-1 ring-accent" : ""}`}
            >
              {t(`slideForm.table.align.${a}`)}
            </button>
          );
        })}
      </span>
      <span role="group" aria-label={t("slideForm.table.highlight.label")} className="flex items-center gap-1">
        {t("slideForm.table.highlight.label")}
        {(["column", "row", "cell"] as const).map((kind) => (
          <button key={kind} type="button" disabled={!sel} onClick={() => { if (sel) add(targets(kind, sel)); }} className={FORM_BTN}>{t(`slideForm.table.highlight.${kind}`)}</button>
        ))}
      </span>
      <span role="group" aria-label={t("slideForm.table.values.label")} className="flex items-center gap-1">
        {t("slideForm.table.values.label")}
        {(["scale", "bar"] as const).map((style) => {
          const places = sel ? readable(valueTargets(style, sel)) : [];
          return (
            <button key={style} type="button" disabled={places.length === 0} title={t(`slideForm.table.values.${style}Hint`)} onClick={() => add(places)} className={FORM_BTN}>{t(`slideForm.table.values.${style}`)}</button>
          );
        })}
      </span>
      <span role="group" aria-label={t("slideForm.table.rating.label")} className="flex items-center gap-1">
        {t("slideForm.table.rating.label")}
        {RATING_GLYPHS.map((glyph, quarters) => {
          const name = t("slideForm.table.rating.filled", { percent: quarters * 25 });
          return <button key={glyph} type="button" disabled={!sel || sel.r2 === 0} title={name} aria-label={name} onClick={() => { if (sel) onTable(rateCells(table, sel, glyph)); }} className={FORM_BTN}><RatingIcon quarters={quarters} /></button>;
        })}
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
        const place = h.col !== undefined ? t("slideForm.table.highlight.columnN", { n: h.col })
          : h.row !== undefined ? t("slideForm.table.highlight.rowN", { n: h.row }) : inside ? describe(r) : "";
        const name = h.style ? t("slideForm.table.values.named", { place, style: t(`slideForm.table.values.${h.style}`) }) : place;
        const changes = h.style !== undefined && (areChanges(valueCells(table, h)) || saysOpinions(table, h)); // green and red unless a colour is chosen
        const now = h.good ? undefined : h.color ?? (changes ? undefined : (h.style ? valueColor : emphasisColor)(table, themeColors, h, tableHeaderColors(themeColors)).scheme?.val ?? (themeColors ? undefined : "accent1"));
        const byChange = t("slideForm.table.values.byChange");
        return (
          <li key={i} data-highlight={i} className="flex flex-wrap items-center gap-1.5 text-xs text-fg2">
            {inside
              ? <button type="button" onClick={() => onSelect(wholeCells(table, r))} className="text-fg2 underline decoration-dotted max-w-60 truncate">{name}</button>
              : <span className="text-danger-soft">{name} {t("slideForm.marks.missing")}</span>}
            <span role="group" aria-label={t("slideForm.table.highlight.color")} className="flex items-center gap-1">
              {changes && (
                <button
                  type="button" title={byChange} aria-label={byChange} aria-pressed={!now && !h.good} onClick={() => { if (now || h.good) set(i, { ...h, color: undefined, good: undefined }); }}
                  className={`grid place-items-center size-6 rounded border ${now || h.good ? "border-edge hover:border-accent/60" : "border-accent ring-1 ring-accent"}`}
                >
                  <span className="inline-block size-3.5 rounded-full border border-edge" style={{ background: `linear-gradient(90deg, #${CHANGE_UP} 50%, #${CHANGE_DOWN} 50%)` }} />
                </button>
              )}
              {ACCENTS.map((a) => {
                const label = t(`slideForm.layoutLook.colors.${a}`);
                return (
                  <button
                    key={a} type="button" title={label} aria-label={label} aria-pressed={a === now}
                    onClick={() => { if (a !== now) set(i, { ...h, color: a, good: undefined }); else if (h.color) set(i, { ...h, color: undefined }); }}
                    className={`grid place-items-center size-6 rounded border ${a === now ? "border-accent ring-1 ring-accent" : "border-edge hover:border-accent/60"}`}
                  >
                    {themeColors?.[a]
                      ? <span className="inline-block size-3.5 rounded-full border border-edge" style={{ background: `#${themeColors[a]}` }} />
                      : <span className="text-[11px]">{a.slice(-1)}</span>}
                  </button>
                );
              })}
            </span>
            {canJudge(table, h) && (
              <select
                aria-label={t("slideForm.table.values.good.label")} value={h.good ?? ""} className={FORM_BTN}
                onChange={(e) => { const good = e.target.value as "" | "high" | "low"; set(i, good ? { ...h, good, color: undefined } : { ...h, good: undefined }); }}
              >
                {(["", "high", "low"] as const).map((g) => <option key={g} value={g}>{t(`slideForm.table.values.good.${g || "none"}`)}</option>)}
              </select>
            )}
            <button type="button" title={t("slideForm.table.highlight.delete")} aria-label={t("slideForm.table.highlight.delete")} onClick={() => onTable(withHighlights(table, highlights.filter((_, k) => k !== i)))} className={`${FORM_BTN} hover:bg-danger hover:text-on-fill`}>🗑</button>
          </li>
        );
      })}
    </ul>
  );
}
