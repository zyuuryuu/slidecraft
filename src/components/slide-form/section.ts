/** section.ts — what every section of the slide form (SlideEditor) receives. One file per kind of content. */
import type { SlideIR } from "../../engine/slide-schema";
import type { LayoutInfo } from "../../engine/template-loader";
import type { NotationUse } from "../../engine/slide-notations";

export interface SectionProps {
  slide: SlideIR;
  layout: LayoutInfo | undefined;
  onChange: (updated: SlideIR) => void;
  /** Open this slide's Markdown with the caret on `use`. */
  onEditMarkdown?: (use: NotationUse) => void;
}
