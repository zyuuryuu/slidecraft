/**
 * GroupField.tsx — #990: one item of a KPI / step / card / comparison slide as a card of plain inputs (group-form
 * decides which text is which). An item that is not of that shape keeps one input with its Markdown.
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { readGroupItem, writeGroupItem, type BodyMode, type GroupField as Field } from "../../engine/group-form";
import { paragraphsToText, textToParagraphs } from "../../engine/field-text";
import type { Paragraph, SlideIR } from "../../engine/slide-schema";
import FieldTextarea, { INPUT } from "./FieldTextarea";

interface Props {
  kind: SlideIR["groupKind"];
  n: number;
  paragraphs: Paragraph[];
  onParagraphs: (paragraphs: Paragraph[]) => void;
  name: string;
  /** Beside the name: the step's "今ここ" switch / the move and delete buttons. */
  mark?: ReactNode;
  buttons?: ReactNode;
  /** The layout has no place for this item, so it is not exported. */
  notDrawn: boolean;
  hasFigure: boolean;
  /** How a body with nothing in it yet is written (as the other items' are). */
  emptyMode: BodyMode;
}

export default function GroupField({ kind, n, paragraphs, onParagraphs, name, mark, buttons, notDrawn, hasFigure, emptyMode }: Props) {
  const { t } = useTranslation();
  const item = readGroupItem(kind, paragraphs);
  // Emptying a body while retyping it must not turn text into bullets or back.
  const [lastMode, setLastMode] = useState<BodyMode | undefined>(item?.mode);
  const mode = item?.mode ?? lastMode ?? emptyMode;
  const isKpi = kind === "kpi";
  const set = (field: Field, text: string) => {
    if (field === "body") setLastMode(mode);
    onParagraphs(writeGroupItem(kind, paragraphs, field, text, mode));
  };
  const caption = (label: string) => <div className="text-[11px] text-muted mb-0.5">{label}</div>;
  const line = (field: "heading" | "value", label: string, value: string, className = "") => (
    <div className="min-w-0">
      {caption(label)}
      <input type="text" aria-label={`${name} ${label}`} value={value} onChange={(e) => set(field, e.target.value)} className={`${INPUT} ${className}`} />
    </div>
  );
  const bodyLabel = isKpi ? t("slideForm.group.note") : t("slideForm.group.body");
  const headingLabel = isKpi ? t("slideForm.group.name") : t("slideForm.group.heading");
  return (
    <div data-notation="group" data-idx={n} data-form="edit" className="min-w-0 bg-panel border border-edge rounded-lg px-2.5 pt-2 pb-2.5 flex flex-col gap-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold text-fg shrink-0">{name}</span>
        {mark}
        <span className="flex-1" />
        {buttons}
      </div>
      {hasFigure && <div className="text-[11px] text-muted">{t("slideForm.group.hasFigure")}</div>}
      {item ? (
        <>
          {isKpi ? (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,9rem)] gap-2">
              {line("heading", headingLabel, item.heading)}
              {line("value", t("slideForm.group.value"), item.value ?? "", "font-semibold")}
            </div>
          ) : line("heading", headingLabel, item.heading)}
          <div>
            {caption(mode === "bullets" ? t("slideForm.group.perLine", { label: bodyLabel }) : bodyLabel)}
            <FieldTextarea text={item.body} onText={(text) => set("body", text)} bullets={mode === "bullets"} rows={isKpi ? 1 : 2} label={`${name} ${bodyLabel}`} />
          </div>
        </>
      ) : (
        <div>
          {caption(t("slideForm.group.raw"))}
          <FieldTextarea text={paragraphsToText(paragraphs)} onText={(text) => onParagraphs(textToParagraphs(text))} rows={4} label={name} className="font-mono" />
        </div>
      )}
      {notDrawn && <div className="text-[11px] text-warn">{t("slideForm.group.notDrawn")}</div>}
    </div>
  );
}
