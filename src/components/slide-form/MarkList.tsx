/**
 * MarkList.tsx — one figure's red circles / boxes in the slide form (#989): shape, what each points at, its label,
 * delete. What a mark points at differs by figure (a cell, a diagram box, a place on an image), so the caller
 * draws that part (`target`).
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { FigureMark } from "../../engine/slide-schema";
import { withLabel } from "../../engine/figure-mark-edit";
import { FORM_BTN, FORM_INPUT } from "./form-styles";
import { useDraft } from "./use-draft";

type Shape = FigureMark["shape"];
const SHAPE_ICON: Record<Shape, string> = { circle: "○", rect: "□" };
const SHAPES: readonly Shape[] = ["circle", "rect"];

function LabelInput({ mark, onMark }: { mark: FigureMark; onMark: (m: FigureMark) => void }) {
  const { t } = useTranslation();
  const draft = useDraft(mark.label ?? "", (text) => {
    const next = withLabel(mark, text);
    if (next.label !== mark.label) onMark(next);
    return next.label ?? "";
  });
  return (
    <input
      aria-label={t("slideForm.marks.text")}
      placeholder={t("slideForm.marks.textPlaceholder")}
      value={draft.text}
      onChange={(e) => draft.onText(e.target.value)}
      onBlur={draft.reset}
      className={`${FORM_INPUT} flex-1 min-w-32`}
    />
  );
}

/** The two "add a mark" buttons. */
export function AddMarkButtons({ onAdd, disabled }: { onAdd: (shape: Shape) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      {SHAPES.map((s) => (
        <button key={s} type="button" disabled={disabled} onClick={() => onAdd(s)} className={FORM_BTN}>
          <span className="text-danger">{SHAPE_ICON[s]}</span> {t(`slideForm.marks.${s}`)}
        </button>
      ))}
    </>
  );
}

interface MarkListProps {
  /** Its place in slideFigures (undefined = the backmost image). */
  figure: number | undefined;
  marks: readonly FigureMark[];
  onMarks: (marks: FigureMark[]) => void;
  target: (mark: FigureMark, onMark: (m: FigureMark) => void) => ReactNode;
}

export default function MarkList({ figure, marks, onMarks, target }: MarkListProps) {
  const { t } = useTranslation();
  if (marks.length === 0) return null;
  return (
    <ul data-notation="marks" data-figure={figure} data-form="edit" aria-label={t("slideForm.marks.label")} className="flex flex-col gap-1.5">
      {marks.map((mark, i) => {
        const set = (m: FigureMark) => onMarks(marks.map((x, k) => (k === i ? m : x)));
        return (
          <li key={i} data-mark={i} className="flex flex-wrap items-center gap-1.5 text-xs text-fg2">
            <select aria-label={t("slideForm.marks.shape")} value={mark.shape} onChange={(e) => set({ ...mark, shape: e.target.value as Shape })} className={FORM_INPUT}>
              {SHAPES.map((s) => <option key={s} value={s}>{SHAPE_ICON[s]} {t(`slideForm.marks.${s}`)}</option>)}
            </select>
            {target(mark, set)}
            <LabelInput mark={mark} onMark={set} />
            <button type="button" title={t("slideForm.marks.delete")} aria-label={t("slideForm.marks.delete")} onClick={() => onMarks(marks.filter((_, k) => k !== i))} className={`${FORM_BTN} hover:bg-danger hover:text-on-accent`}>🗑</button>
          </li>
        );
      })}
    </ul>
  );
}
