/** GroupItems.tsx — #990: the items of a KPI / step / card / comparison slide: one card each, add / delete / reorder. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  MAX_GROUP_ITEMS, addGroupItem, deleteGroupItem, groupItemCount, groupItemHasFigure, itemBody, moveGroupItem, readGroupItem, setCurrentStep, setGroupItem,
  type BodyMode,
} from "../../engine/group-form";
import { paragraphsToText } from "../../engine/field-text";
import { hasNumberHeading, headingToNumber, numberHeadings, numberToHeading } from "../../engine/number-heading";
import type { Paragraph, SlideIR } from "../../engine/slide-schema";
import { takesMark } from "../../engine/md-separators";
import { commonRows, rowsFit } from "../../engine/item-rows";
import GroupField from "./GroupField";
import ItemList from "./ItemList";
import SplitToggle from "./SplitToggle";

interface Props {
  slide: SlideIR;
  onChange: (updated: SlideIR) => void;
  notDrawn: ReadonlySet<string>;
  /** Set when the items are plain `<!-- col -->` columns (#1267): how many the layout holds. They carry no mark. */
  plainColumns?: number;
}

type ItemKind = "kpi" | "step" | "card" | "compare" | "beforeAfter";

export default function GroupItems({ slide, onChange, notDrawn, plainColumns }: Props) {
  const { t } = useTranslation();
  const kind = slide.groupKind as ItemKind; // TextFields renders this for isGroupedSlide only
  const count = groupItemCount(slide);
  const written = (n: number) => slide.placeholders.find((p) => p.idx === String(n))?.paragraphs ?? [];
  // #1276: a KPI written number first ("### 384 時間") shows its number in the number's input, as it is drawn. Which way
  // an item is written is settled when it is opened: typing "3 年の…" as a name must not move the text to another input.
  const numberFirst = numberHeadings(slide);
  const [edited, setEdited] = useState<{ n: number; text: string; numberFirst: boolean }>();
  const isNumberFirst = (n: number) => (edited?.n === n && edited.text === paragraphsToText(written(n)) ? edited.numberFirst : numberFirst.has(String(n)));
  const paragraphs = (n: number) => (isNumberFirst(n) && hasNumberHeading(written(n), n) ? headingToNumber(written(n)) : written(n));
  const edit = (n: number, p: Paragraph[]) => {
    const keep = isNumberFirst(n) && !p[0]?.heading; // a name typed above the number: the usual order from here on
    const next = keep ? numberToHeading(p, n) : p;
    setEdited({ n, text: paragraphsToText(next), numberFirst: keep });
    onChange(setGroupItem(slide, n, next));
  };
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  const modes = numbers.map((n) => readGroupItem(kind, paragraphs(n))?.mode).filter((m): m is BodyMode => m === "bullets" || m === "plain");
  const emptyMode = modes[0] ?? (kind === "kpi" ? "plain" : "bullets");
  // Lines every item has (担当・期限 …) get inputs of their own. Looked for when the slide is opened: typing such a
  // line must not swap the input under the caret.
  const bodies = numbers.map((n) => itemBody(kind, paragraphs(n)));
  const [found] = useState(() => (kind !== "kpi" && bodies.every((b) => b !== null) ? commonRows(bodies) : null));
  const [asRows, setAsRows] = useState(true);
  const rows = found && bodies.every((b) => b !== null) && rowsFit(found, bodies) ? found : undefined;
  const pair = (kind === "compare" || kind === "beforeAfter") && count === 2;
  const canAdd = count < (kind === "compare" || kind === "beforeAfter" ? 2 : plainColumns ?? MAX_GROUP_ITEMS);

  return (
    // `step *` has one switch per step, so the notation's element is the list itself.
    <div className="flex flex-col gap-2" {...(slide.currentSteps?.length && takesMark(kind) ? { "data-notation": "currentSteps", "data-form": "edit" } : {})}>
      <ItemList
        title={t(`slideForm.group.list.${kind}`, { n: count })}
        count={count}
        name={(n) => (pair || (kind === "beforeAfter" && n <= 2) ? t(`slideForm.group.side.${kind as "compare" | "beforeAfter"}.${n as 1 | 2}`) : t(`slideForm.group.item.${kind}`, { n }))}
        {...(pair ? { swap: t(`slideForm.group.swap.${kind as "compare" | "beforeAfter"}`) } : {})}
        {...(canAdd ? { add: t(`slideForm.group.add.${kind}`) } : {})}
        aside={rows && <SplitToggle split={asRows} onSplit={setAsRows} />}
        onAdd={() => onChange(addGroupItem(slide))}
        onMove={(n, by) => onChange(moveGroupItem(slide, n, by))}
        onDelete={(n) => onChange(deleteGroupItem(slide, n))}
        blocked={(n) => (groupItemHasFigure(slide, n) ? t("slideForm.group.deleteHasFigure") : undefined)}
      >
        {(n, name, buttons) => (
          <GroupField
            key={n}
            kind={kind}
            name={name}
            paragraphs={paragraphs(n)}
            onParagraphs={(p) => edit(n, p)}
            slot={{ n, notDrawn: notDrawn.has(String(n)), hasFigure: groupItemHasFigure(slide, n) }}
            {...(rows && asRows ? { rows } : {})}
            emptyMode={emptyMode}
            mark={plainColumns === undefined && takesMark(kind) && (
              <label className="flex items-center gap-1 text-fg2">
                <input type="checkbox" className="accent-accent" checked={!!slide.currentSteps?.includes(n)} onChange={(e) => onChange(setCurrentStep(slide, n, e.target.checked))} />
                {t(kind === "step" ? "slideForm.group.current" : "slideForm.group.marked")}
              </label>
            )}
            buttons={buttons}
          />
        )}
      </ItemList>
    </div>
  );
}
