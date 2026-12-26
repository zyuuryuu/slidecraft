/**
 * BodyField.tsx — a body text. When its lines repeat a shape (numbered steps, 名前：内容, a schedule …) it opens as
 * separate inputs, else — or by choice — as the one text field. What it shows is decided when the slide opens or its
 * text changes from elsewhere (undo, the AI), never while typing: an input must not turn into another under the caret.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addBodyItem, bodyParagraphs, deleteBodyItem, groupParagraphs, hasShape, isBodyOf, moveBodyItem, readBody, setBodyItem, setLine,
  type BodyForm, type HeadedBlock, type LinesBlock,
} from "../../engine/body-form";
import { readGroupItem } from "../../engine/group-form";
import { paragraphsToText, textToParagraphs } from "../../engine/field-text";
import type { Paragraph } from "../../engine/slide-schema";
import type { NotationId } from "../../engine/slide-notations";
import { INPUT } from "./FieldTextarea";
import GroupField from "./GroupField";
import ItemBody from "./ItemBody";
import ItemList from "./ItemList";
import LineItem from "./LineItem";
import PlaceholderField from "./PlaceholderField";
import SplitToggle from "./SplitToggle";
import type { FieldName } from "./placeholder-label";

interface Props {
  notation: NotationId;
  contentIdx: string;
  paragraphs: Paragraph[];
  onParagraphs: (paragraphs: Paragraph[]) => void;
  name: FieldName;
  notDrawn: boolean;
  autoFocus?: boolean;
}

export default function BodyField({ paragraphs, onParagraphs, ...field }: Props) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(() => readBody(paragraphs));
  const [split, setSplit] = useState(() => hasShape(opened));
  // `opened` counts only while it still says what the slide says.
  const form = split && isBodyOf(opened, paragraphs) ? opened : readBody(paragraphs);
  const toggle = hasShape(form) && <SplitToggle split={split} onSplit={(on) => { setOpened(readBody(paragraphs)); setSplit(on); }} />;
  if (!split || !hasShape(form)) {
    return <PlaceholderField {...field} text={paragraphsToText(paragraphs)} onText={(text) => onParagraphs(textToParagraphs(text))} aside={toggle} />;
  }

  const { name, notDrawn } = field;
  const change = (next: BodyForm) => { setOpened(next); onParagraphs(bodyParagraphs(next)); };
  // Every list, heading and text of the body is told apart by number when there are several.
  const label = (b: number, word: string, same: (i: number) => boolean) => {
    const twins = form.blocks.flatMap((_, i) => (same(i) ? [i] : []));
    return `${name.label} ${twins.length > 1 ? t("slideForm.role.numbered", { label: word, n: twins.indexOf(b) + 1 }) : word}`;
  };
  const list = (b: number, block: LinesBlock | HeadedBlock) => {
    const { shape } = block;
    const twins = form.blocks.flatMap((x, i) => ((x.type === "lines" || x.type === "headed") && x.shape === shape ? [i] : []));
    const prefix = twins.length > 1 ? `${name.label} ${twins.indexOf(b) + 1} ` : "";
    const pair = shape === "compare"; // two items by definition
    const modes = block.type === "headed" ? block.items.map((i) => readGroupItem(shape as HeadedBlock["shape"], groupParagraphs(block, i))?.mode) : [];
    return (
      <div key={b} data-shape={shape} className="flex flex-col gap-2">
        <ItemList
          title={t(`slideForm.body.list.${shape}`, { n: block.items.length })}
          count={block.items.length}
          name={(n) => prefix + (pair ? t(`slideForm.group.side.compare.${n as 1 | 2}`) : t(`slideForm.body.item.${shape}`, { n }))}
          {...(shape === "compare" ? { swap: t("slideForm.group.swap.compare") } : { add: t(`slideForm.body.add.${shape}`) })}
          onAdd={() => change(addBodyItem(form, b))}
          onMove={(n, by) => change(moveBodyItem(form, b, n - 1, by))}
          onDelete={(n) => change(deleteBodyItem(form, b, n - 1))}
          dense={block.type === "lines"}
        >
          {(n, itemName, buttons) => block.type === "lines" ? (
            <LineItem key={n} shape={block.shape} parts={block.items[n - 1].parts!} onParts={(p) => change(setLine(form, b, n - 1, p))} name={itemName} first={n === 1} buttons={buttons} />
          ) : (
            <GroupField
              key={n}
              kind={block.shape}
              name={itemName}
              paragraphs={groupParagraphs(block, block.items[n - 1])}
              onParagraphs={(p) => change(setBodyItem(form, b, n - 1, p))}
              buttons={buttons}
              {...(block.rows ? { rows: block.rows } : {})}
              emptyMode={block.nested ? "bullets" : modes.find((m) => m === "bullets" || m === "plain") ?? (shape === "kpi" ? "plain" : "bullets")}
            />
          )}
        </ItemList>
      </div>
    );
  };
  return (
    <div data-notation={field.notation} data-idx={field.contentIdx} data-form="edit" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-fg2" title={name.internal}>{name.label}</div>
        {toggle}
      </div>
      {form.blocks.map((block, b) => {
        if (block.type === "lines" || block.type === "headed") return list(b, block);
        const ps = block.items[0].paragraphs;
        const set = (p: Paragraph[]) => change(setBodyItem(form, b, 0, p));
        const text = label(b, t(`slideForm.body.${block.type}`), (i) => form.blocks[i].type === block.type);
        return block.type === "heading" ? (
          <input
            key={b}
            type="text"
            aria-label={text}
            placeholder={t("slideForm.body.heading")}
            value={paragraphsToText(ps).replace(/^### /, "")}
            onChange={(e) => set(e.target.value ? textToParagraphs(`### ${e.target.value}`) : [])}
            className={`${INPUT} mt-1 font-semibold`}
          />
        ) : <ItemBody key={b} kind={undefined} paragraphs={ps} onParagraphs={set} caption={t("slideForm.body.text")} label={text} rows={1} emptyMode="plain" />;
      })}
      {notDrawn && <div className="text-[11px] text-warn">{t("slideForm.text.notDrawn", { label: name.label })}</div>}
    </div>
  );
}
