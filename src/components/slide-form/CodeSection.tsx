/** CodeSection.tsx — the slide form's code / log blocks. Shown as a line for now; the text input is #989 (step 2). */
import FigureGuides from "./FigureGuides";
import { figuresOf } from "./figure-summary";
import type { SectionProps } from "./section";

export default function CodeSection({ slide, onEditMarkdown }: SectionProps) {
  return <FigureGuides figures={figuresOf(slide, "code")} onEditMarkdown={onEditMarkdown} />;
}
