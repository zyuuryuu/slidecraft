/** FigureGuides.tsx — a GuideRow for each given body visual (the ones a section has no input for yet, #989). */
import { useTranslation } from "react-i18next";
import { figureNotation } from "../../engine/slide-notations";
import GuideRow from "./GuideRow";
import { figureLabel, figureSummary, type FigureAt } from "./figure-summary";
import type { SectionProps } from "./section";

export default function FigureGuides({ figures, onEditMarkdown }: Pick<SectionProps, "onEditMarkdown"> & { figures: FigureAt[] }) {
  const { t } = useTranslation();
  return (
    <>
      {figures.map(({ figure, block }) => (
        <GuideRow key={figure} use={{ id: figureNotation(block), figure }} label={figureLabel(block, t)} detail={figureSummary(block, t)} onEditMarkdown={onEditMarkdown} />
      ))}
    </>
  );
}
