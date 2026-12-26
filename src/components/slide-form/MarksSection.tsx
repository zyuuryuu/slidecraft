/**
 * MarksSection.tsx — the slide form's red circles / boxes (`<!-- mark: … -->`) over a table, diagram or image.
 * Shown as a line per figure for now; choosing the cell and the shape is #989 (step 2).
 */
import { useTranslation } from "react-i18next";
import { slideFigures } from "../../engine/slide-figures";
import { slideNotations } from "../../engine/slide-notations";
import GuideRow from "./GuideRow";
import { figureLabel } from "./figure-summary";
import type { SectionProps } from "./section";

export default function MarksSection({ slide, onEditMarkdown }: SectionProps) {
  const { t } = useTranslation();
  const figures = slideFigures(slide);
  return (
    <>
      {slideNotations(slide).filter((u) => u.id === "marks").map((u) => {
        const f = u.figure === undefined ? undefined : figures[u.figure];
        const marks = (f ? "marks" in f && f.marks : slide.image?.marks) || [];
        const on = f ? figureLabel(f, t) : t("slideEditor.figureKind.image");
        const detail = [t("slideForm.marks.count", { on, n: marks.length }), ...marks.flatMap((m) => m.label ?? [])].join(" · ");
        return <GuideRow key={u.figure ?? "behind"} use={u} label={t("slideForm.marks.label")} detail={detail} onEditMarkdown={onEditMarkdown} />;
      })}
    </>
  );
}
