/** DiagramLooks.tsx — the direction of a box-and-line figure and the colours of its boxes (diagram-look-edit). */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DIRECTIONS, readBoxLooks, readDirection, setBoxLook, setDirection, type Direction } from "../../engine/diagram-look-edit";

const SELECT = "px-1.5 py-1 bg-field border border-edge rounded text-xs text-fg";

export function DirectionChoice({ source, format, onSource }: { source: string; format: "diagram" | "mermaid"; onSource: (source: string) => void }) {
  const { t } = useTranslation();
  const direction = readDirection(source, format);
  if (!direction) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-fg2">
      {t("slideForm.diagram.direction")}
      <select value={direction} onChange={(e) => onSource(setDirection(source, format, e.target.value as Direction))} className={SELECT}>
        {DIRECTIONS.map((d) => <option key={d} value={d}>{t(`slideForm.diagram.directions.${d}`)}</option>)}
      </select>
    </label>
  );
}

const COLORS = ["fill", "border", "font_color"] as const;
/** What the colour picker opens with while the box takes its colour from the template. */
const START = { fill: "#94A3B8", border: "#94A3B8", font_color: "#FFFFFF" };

export function BoxLooks({ source, onSource }: { source: string; onSource: (source: string) => void }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(0);
  const boxes = readBoxLooks(source);
  if (!boxes) return null;
  const at = Math.min(selected, boxes.length - 1);
  const { look } = boxes[at];
  const own = COLORS.some((c) => look[c]) || !!look.border_dash;
  return (
    <div className="flex flex-col gap-2 text-xs text-fg2">
      <select aria-label={t("slideForm.diagram.box")} value={at} onChange={(e) => setSelected(Number(e.target.value))} className={SELECT}>
        {boxes.map((b, i) => <option key={b.id} value={i}>{(b.label || b.id).replace(/\n/g, " ")}</option>)}
      </select>
      <div className="flex items-center gap-3 flex-wrap">
        {COLORS.map((c) => (
          <label key={c} className="flex items-center gap-1">
            {t(`slideForm.diagram.colors.${c}`)}
            <input
              type="color"
              value={look[c] ?? START[c]}
              onChange={(e) => onSource(setBoxLook(source, at, { [c]: e.target.value.toUpperCase() }))}
              className="w-7 h-6 bg-transparent border border-edge rounded p-0"
            />
            {!look[c] && <span className="text-[11px] text-muted">{t("slideForm.diagram.auto")}</span>}
          </label>
        ))}
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={!!look.border_dash} onChange={(e) => onSource(setBoxLook(source, at, { border_dash: e.target.checked }))} />
          {t("slideForm.diagram.borderDash")}
        </label>
        {own && (
          <button
            type="button"
            onClick={() => onSource(setBoxLook(source, at, { fill: undefined, border: undefined, font_color: undefined, border_dash: undefined }))}
            className="px-2 py-1 rounded border border-edge bg-field text-xs hover:border-accent/60"
          >
            {t("slideForm.diagram.toAuto")}
          </button>
        )}
      </div>
    </div>
  );
}
