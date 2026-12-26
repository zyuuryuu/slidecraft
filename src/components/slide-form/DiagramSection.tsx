/**
 * DiagramSection.tsx — the slide form's first diagram / Mermaid block (DiagramEditor). A 2nd+ one is edited in
 * FigureList. A slide with one of EACH kind edits the Mermaid one there is an editor for; the other is listed.
 */
import DiagramEditor from "../DiagramEditor";
import FigureGuides from "./FigureGuides";
import { figuresOf } from "./figure-summary";
import type { SectionProps } from "./section";

export default function DiagramSection({ slide, onChange, onEditMarkdown }: SectionProps) {
  if (!slide.diagram && !slide.mermaidBlock) return null;
  // DiagramEditor opens the Mermaid block when there is one, else the diagram.
  const diagram = figuresOf(slide, "diagram")[0];
  const mermaid = figuresOf(slide, "mermaid")[0];
  const edited = mermaid ?? diagram;
  return (
    <>
      <div data-notation={mermaid ? "mermaid" : "diagram"} data-figure={edited.figure} data-form="edit">
        <DiagramEditor
          slide={slide}
          onUpdateDiagramYaml={(yaml) => onChange({ ...slide, diagram: slide.diagram ? { ...slide.diagram, yaml } : { yaml, placeholderIdx: "1" } })}
          onUpdateMermaid={(text) => onChange({ ...slide, mermaidBlock: slide.mermaidBlock ? { ...slide.mermaidBlock, mermaid: text } : { mermaid: text, placeholderIdx: "1" } })}
          onChange={onChange}
        />
      </div>
      {mermaid && diagram && <FigureGuides figures={[diagram]} onEditMarkdown={onEditMarkdown} />}
    </>
  );
}
