/**
 * DiagramSection.tsx — the slide form's first diagram / Mermaid block. The texts people change most (box names,
 * arrow labels) come first as plain inputs (#990); the arrow looks and the source itself are folded below. A 2nd+
 * one is edited in FigureList. A slide with one of EACH kind edits the Mermaid one there is an editor for; the
 * other is listed.
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { readDiagramTexts } from "../../engine/diagram-text-edit";
import { validateDiagramSource } from "../../engine/mermaid-to-diagram";
import DiagramEditor from "../DiagramEditor";
import EdgeStyleControls from "../EdgeStyleControls";
import DiagramTexts from "./DiagramTexts";
import FigureGuides from "./FigureGuides";
import { figuresOf } from "./figure-summary";
import type { SectionProps } from "./section";

function Fold({ title, hint, open: initial, children }: { title: string; hint: string; open: boolean; children: ReactNode }) {
  const [toggled, setToggled] = useState<boolean>();
  const open = toggled ?? initial;
  return (
    <div className="border-t border-edge pt-2">
      <button type="button" aria-expanded={open} onClick={() => setToggled(!open)} className="w-full flex items-center justify-between gap-2 text-left text-xs">
        <span className="text-fg2">{title}</span>
        <span className="text-muted">{hint} {open ? "▾" : "▸"}</span>
      </button>
      {open && <div className="mt-1.5">{children}</div>}
    </div>
  );
}

export default function DiagramSection({ slide, onChange, onEditMarkdown }: SectionProps) {
  const { t } = useTranslation();
  if (!slide.diagram && !slide.mermaidBlock) return null;
  // DiagramEditor opens the Mermaid block when there is one, else the diagram.
  const diagram = figuresOf(slide, "diagram")[0];
  const mermaid = figuresOf(slide, "mermaid")[0];
  const edited = mermaid ?? diagram;
  const source = mermaid ? undefined : slide.diagram?.yaml;
  const setYaml = (yaml: string) => onChange({ ...slide, diagram: slide.diagram ? { ...slide.diagram, yaml } : { yaml, placeholderIdx: "1" } });
  const texts = source !== undefined && !validateDiagramSource(source, "yaml") ? readDiagramTexts(source) : null;
  return (
    <>
      <div data-notation={mermaid ? "mermaid" : "diagram"} data-figure={edited.figure} data-form="edit" className="flex flex-col gap-2">
        {source !== undefined && texts && <DiagramTexts source={source} texts={texts} onSource={setYaml} />}
        {source !== undefined && texts && texts.edges.length > 0 && (
          <Fold title={t("slideForm.diagram.lines")} hint={t("slideForm.diagram.linesHint")} open={false}>
            <EdgeStyleControls diagramYaml={source} onChange={setYaml} />
          </Fold>
        )}
        {/* Open when it is the only way in: Mermaid, a chart without boxes, a source with an error. */}
        <Fold title={t("slideForm.diagram.source")} hint={t("slideForm.diagram.sourceHint")} open={!texts || texts.nodes.length === 0}>
          <DiagramEditor
            slide={slide}
            onUpdateDiagramYaml={setYaml}
            onUpdateMermaid={(text) => onChange({ ...slide, mermaidBlock: slide.mermaidBlock ? { ...slide.mermaidBlock, mermaid: text } : { mermaid: text, placeholderIdx: "1" } })}
            onChange={onChange}
          />
        </Fold>
      </div>
      {mermaid && diagram && <FigureGuides figures={[diagram]} onEditMarkdown={onEditMarkdown} />}
    </>
  );
}
