/** TableSection.tsx — the slide form's tables. Shown as a line for now; the cell grid is #989 (step 2). */
import FigureGuides from "./FigureGuides";
import { figuresOf } from "./figure-summary";
import type { SectionProps } from "./section";

export default function TableSection({ slide, onEditMarkdown }: SectionProps) {
  return <FigureGuides figures={figuresOf(slide, "table")} onEditMarkdown={onEditMarkdown} />;
}
