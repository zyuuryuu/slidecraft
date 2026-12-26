/** GroupItems.tsx — #990: the items of a KPI / step / card / comparison slide: one card each, add / delete / reorder. */
import { useTranslation } from "react-i18next";
import type { SlideIR } from "../../engine/slide-schema";
import {
  MAX_GROUP_ITEMS, addGroupItem, deleteGroupItem, groupItemCount, groupItemHasFigure, moveGroupItem, readGroupItem, setCurrentStep, setGroupItem,
  type BodyMode,
} from "../../engine/group-form";
import GroupField from "./GroupField";

interface Props {
  slide: SlideIR;
  onChange: (updated: SlideIR) => void;
  notDrawn: ReadonlySet<string>;
}

type ItemKind = "kpi" | "step" | "card" | "compare" | "beforeAfter";
const BTN = "w-6 h-6 flex items-center justify-center rounded bg-field border border-edge text-fg2 text-xs shrink-0 disabled:opacity-40";
const ADD = "w-fit px-2.5 py-1 rounded border border-dashed border-edge2 text-xs text-fg2 hover:border-accent/60";

export default function GroupItems({ slide, onChange, notDrawn }: Props) {
  const { t } = useTranslation();
  const kind = slide.groupKind as ItemKind; // TextFields renders this for isGroupedSlide only
  const count = groupItemCount(slide);
  const paragraphs = (n: number) => slide.placeholders.find((p) => p.idx === String(n))?.paragraphs ?? [];
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  const modes = numbers.map((n) => readGroupItem(kind, paragraphs(n))?.mode).filter((m): m is BodyMode => m === "bullets" || m === "plain");
  const emptyMode = modes[0] ?? (kind === "kpi" ? "plain" : "bullets");
  // Two sides: shown beside each other as on the slide, swapped rather than ordered.
  const pair = (kind === "compare" || kind === "beforeAfter") && count === 2;
  const name = (n: number) => (pair || (kind === "beforeAfter" && n <= 2) ? t(`slideForm.group.side.${kind as "compare" | "beforeAfter"}.${n as 1 | 2}`) : t(`slideForm.group.item.${kind}`, { n }));

  const cards = numbers.map((n) => {
    const label = name(n);
    const hasFigure = groupItemHasFigure(slide, n);
    return (
      <GroupField
        key={n}
        kind={kind}
        n={n}
        name={label}
        paragraphs={paragraphs(n)}
        onParagraphs={(p) => onChange(setGroupItem(slide, n, p))}
        notDrawn={notDrawn.has(String(n))}
        hasFigure={hasFigure}
        emptyMode={emptyMode}
        mark={kind === "step" && (
          <label className="flex items-center gap-1 text-fg2">
            <input type="checkbox" className="accent-accent" checked={!!slide.currentSteps?.includes(n)} onChange={(e) => onChange(setCurrentStep(slide, n, e.target.checked))} />
            {t("slideForm.group.current")}
          </label>
        )}
        buttons={!pair && (
          <>
            <button type="button" className={`${BTN} hover:border-accent/60`} disabled={n === 1} title={t("slideForm.group.up", { name: label })} onClick={() => onChange(moveGroupItem(slide, n, -1))}>↑</button>
            <button type="button" className={`${BTN} hover:border-accent/60`} disabled={n === count} title={t("slideForm.group.down", { name: label })} onClick={() => onChange(moveGroupItem(slide, n, 1))}>↓</button>
            <button
              type="button"
              className={`${BTN} enabled:hover:bg-danger enabled:hover:text-on-accent`}
              disabled={count === 1 || hasFigure}
              title={hasFigure ? t("slideForm.group.deleteHasFigure") : t("slideForm.group.delete", { name: label })}
              onClick={() => onChange(deleteGroupItem(slide, n))}
            >
              🗑
            </button>
          </>
        )}
      />
    );
  });

  const canAdd = count < (kind === "compare" || kind === "beforeAfter" ? 2 : MAX_GROUP_ITEMS);
  return (
    // `step *` has one switch per step, so the notation's element is the list itself.
    <div className="flex flex-col gap-2" {...(slide.currentSteps?.length && kind === "step" ? { "data-notation": "currentSteps", "data-form": "edit" } : {})}>
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-fg">
        <span>{t(`slideForm.group.list.${kind}`, { n: count })}</span>
        {pair && <button type="button" className={`${ADD} font-normal`} onClick={() => onChange(moveGroupItem(slide, 1, 1))}>{t(`slideForm.group.swap.${kind as "compare" | "beforeAfter"}`)}</button>}
      </div>
      {pair ? <div className="grid grid-cols-2 gap-2">{cards}</div> : cards}
      {canAdd && <button type="button" className={ADD} onClick={() => onChange(addGroupItem(slide))}>{t(`slideForm.group.add.${kind}`)}</button>}
    </div>
  );
}
