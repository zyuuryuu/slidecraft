/**
 * FigureList.tsx — #392 段 3: the SlideEditor's list of a slide's body visuals (figures), shown only when
 * the slide has two or more (a single-visual slide gets nothing new). Each row can move earlier / later
 * (= the order they are written to Markdown and placed into body regions) and be deleted; a 2nd+ diagram
 * or Mermaid block gets its source field here, a chart its names and numbers above it (#1068) (the first of each kind keeps DiagramEditor / the image
 * block below). Every change goes through the one writer, engine/slide-figure-edit (R8).
 */
import { useTranslation } from "react-i18next";
import type { SlideIR, FigureBlock } from "../engine/slide-schema";
import { slideFigures } from "../engine/slide-figures";
import { readChartTables } from "../engine/chart-table-edit";
import { validateDiagramSource } from "../engine/mermaid-to-diagram";
import ChartTables from "./slide-form/ChartTables";
import { figureLabel, figureSummary } from "./slide-form/figure-summary";
import { moveFigure, removeFigure, updateFigure } from "../engine/slide-figure-edit";

interface FigureListProps {
  slide: SlideIR;
  onChange: (updated: SlideIR) => void;
}

const BTN = "w-6 h-6 flex items-center justify-center rounded bg-field border border-edge text-fg2 text-xs shrink-0 disabled:opacity-40";

export default function FigureList({ slide, onChange }: FigureListProps) {
  const { t } = useTranslation();
  const figures = slideFigures(slide);
  if (figures.length < 2) return null;
  const seen = new Set<string>();
  return (
    <div className="border border-edge rounded p-2 flex flex-col gap-1.5">
      <div className="text-[10px] uppercase tracking-wider text-faint">{t("slideEditor.figureList")}</div>
      {figures.map((f, n) => {
        const primary = !seen.has(f.kind);
        seen.add(f.kind);
        const source = !primary && f.kind === "diagram" ? f.yaml : !primary && f.kind === "mermaid" ? f.mermaid : undefined;
        const chart = !primary && f.kind === "diagram" && !validateDiagramSource(f.yaml, "yaml") ? readChartTables(f.yaml) : null;
        return (
          <div key={n} data-figure-row={n} data-kind={f.kind} className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-fg2 shrink-0">{n + 1}. {figureLabel(f, t)}</span>
              <span className="flex-1 min-w-0 truncate text-faint">{figureSummary(f, t)}</span>
              <button type="button" className={`${BTN} hover:border-accent/60`} disabled={n === 0} title={t("slideEditor.figureUp")} onClick={() => onChange(moveFigure(slide, n, n - 1))}>↑</button>
              <button type="button" className={`${BTN} hover:border-accent/60`} disabled={n === figures.length - 1} title={t("slideEditor.figureDown")} onClick={() => onChange(moveFigure(slide, n, n + 1))}>↓</button>
              <button type="button" className={`${BTN} hover:bg-danger hover:text-on-accent`} title={t("slideEditor.figureDelete")} onClick={() => onChange(removeFigure(slide, n))}>🗑</button>
            </div>
            {chart && f.kind === "diagram" && <ChartTables source={f.yaml} chart={chart} onSource={(yaml) => onChange(updateFigure(slide, n, { ...f, yaml }))} />}
            {source !== undefined && (
              <textarea
                data-notation={f.kind}
                data-figure={n}
                data-form="edit"
                value={source}
                onChange={(e) => onChange(updateFigure(slide, n, f.kind === "diagram" ? { ...f, yaml: e.target.value } : { ...f, mermaid: e.target.value } as FigureBlock))}
                rows={4}
                className="w-full px-2 py-1.5 bg-field border border-edge rounded text-xs text-fg font-mono resize-y"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
