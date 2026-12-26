/** LayoutBlockSection.tsx — the slide form's ```layout blocks (cards etc.). Shown as a line for now; editing their text is #993. */
import FigureGuides from "./FigureGuides";
import { figuresOf } from "./figure-summary";
import type { SectionProps } from "./section";

export default function LayoutBlockSection({ slide, onEditMarkdown }: SectionProps) {
  return <FigureGuides figures={figuresOf(slide, "layoutBlock")} onEditMarkdown={onEditMarkdown} />;
}
