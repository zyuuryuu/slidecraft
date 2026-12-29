/**
 * GroupField.tsx — #990: one item (KPI / step / card / side of a comparison) as a card of plain inputs. Which text
 * is which is group-form's, for the items of a `<!-- kpi -->` … slide and for those found in a plain body alike.
 * With `rows` the body is one input per named line. An item of another shape keeps one input with its Markdown.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { itemBody, readGroupItem, setItemBody, writeGroupItem, type BodyMode } from "../../engine/group-form";
import { readRow, writeRow, type ItemRows } from "../../engine/item-rows";
import { paragraphsToText, textToParagraphs } from "../../engine/field-text";
import type { Paragraph, SlideIR } from "../../engine/slide-schema";
import FieldTextarea, { INPUT } from "./FieldTextarea";
import ItemBody from "./ItemBody";

interface Props {
  kind: SlideIR["groupKind"];
  paragraphs: Paragraph[];
  onParagraphs: (paragraphs: Paragraph[]) => void;
  name: string;
  /** Beside the name: the step's "現在地" switch / the move and delete buttons. */
  mark?: ReactNode;
  buttons?: ReactNode;
  /** The names all the items' lines share (担当・期限 …). */
  rows?: ItemRows;
  /** How a body with nothing in it yet is written (as the other items' are). */
  emptyMode: BodyMode;
  /** A declared item: its place on the slide. */
  slot?: { n: number; /** The layout has no place for it, so it is not exported. */ notDrawn: boolean; hasFigure: boolean };
}

export default function GroupField({ kind, paragraphs, onParagraphs, name, mark, buttons, rows, emptyMode, slot }: Props) {
  const { t } = useTranslation();
  const item = readGroupItem(kind, paragraphs);
  const body = itemBody(kind, paragraphs) ?? [];
  const isKpi = kind === "kpi";
  const caption = (label: string) => <div className="text-[11px] text-muted mb-0.5">{label}</div>;
  const line = (label: string, value: string, write: (text: string) => Paragraph[], className = "") => (
    <div className="min-w-0">
      {caption(label)}
      <input type="text" aria-label={`${name} ${label}`} value={value} onChange={(e) => onParagraphs(write(e.target.value))} className={`${INPUT} ${className}`} />
    </div>
  );
  const part = (field: "heading" | "value") => (text: string) => writeGroupItem(kind, paragraphs, field, text);
  const bodyLabel = isKpi ? t("slideForm.group.note") : t("slideForm.group.body");
  const headingLabel = isKpi ? t("slideForm.group.name") : t("slideForm.group.heading");
  return (
    <div {...(slot ? { "data-notation": "group", "data-idx": slot.n, "data-form": "edit" } : {})} className="min-w-0 bg-panel border border-edge rounded-lg px-2.5 pt-2 pb-2.5 flex flex-col gap-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold text-fg shrink-0">{name}</span>
        {mark}
        <span className="flex-1" />
        {buttons}
      </div>
      {slot?.hasFigure && <div className="text-[11px] text-muted">{t("slideForm.group.hasFigure")}</div>}
      {item ? (
        <>
          {isKpi ? (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,9rem)] gap-2">
              {line(headingLabel, item.heading, part("heading"))}
              {line(t("slideForm.group.value"), item.value ?? "", part("value"), "font-semibold")}
            </div>
          ) : line(headingLabel, item.heading, part("heading"))}
          {rows ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
              {rows.names.map((row) => <div key={row}>{line(row, readRow(body, row), (text) => setItemBody(kind, paragraphs, writeRow(body, rows, row, text)))}</div>)}
            </div>
          ) : <ItemBody kind={kind} paragraphs={paragraphs} onParagraphs={onParagraphs} caption={bodyLabel} label={`${name} ${bodyLabel}`} rows={isKpi ? 1 : 2} emptyMode={emptyMode} />}
        </>
      ) : (
        <div>
          {caption(t("slideForm.group.raw"))}
          <FieldTextarea text={paragraphsToText(paragraphs)} onText={(text) => onParagraphs(textToParagraphs(text))} rows={4} label={name} className="font-mono" />
        </div>
      )}
      {slot?.notDrawn && <div className="text-[11px] text-warn">{t("slideForm.group.notDrawn")}</div>}
    </div>
  );
}
