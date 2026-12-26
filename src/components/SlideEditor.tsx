/**
 * SlideEditor.tsx — Per-slide editing panel (the "Form" view).
 *
 * Only puts the sections in order; each kind of content has its own file in slide-form/, and a new kind gets
 * a new one. What a slide can carry, and so what the sections must show between them, is the table in
 * engine/slide-notations (checked by tests/form-notation-coverage-989.test.tsx).
 */

import type { SectionProps } from "./slide-form/section";
import LayoutSection from "./slide-form/LayoutSection";
import TextFields from "./slide-form/TextFields";
import DiagramSection from "./slide-form/DiagramSection";
import TableSection from "./slide-form/TableSection";
import CodeSection from "./slide-form/CodeSection";
import LayoutBlockSection from "./slide-form/LayoutBlockSection";
import ImageSection from "./slide-form/ImageSection";
import MarksSection from "./slide-form/MarksSection";
import SettingsSection from "./slide-form/SettingsSection";
import FigureList from "./FigureList";

interface SlideEditorProps extends SectionProps {
  /** The LOADED template's actual layout names for the picker. Falls back to the canonical names
   *  when no template is loaded. (Offering canonical names for a non-canonical master made the picker
   *  a no-op: every pick was absent from the catalog and degraded to the same layout.) */
  layoutNames?: string[];
  /** The layout `Auto` actually resolved to (so the UI can show "Auto → X"). */
  resolvedLayout?: string;
  /** Ranked layout candidates (auto pick first) — shown as one-click "also try" chips. */
  suggestions?: string[];
}

export default function SlideEditor({ layoutNames, resolvedLayout, suggestions, ...section }: SlideEditorProps) {
  return (
    <div className="h-full overflow-auto p-3 flex flex-col gap-3">
      <LayoutSection {...section} layoutNames={layoutNames} resolvedLayout={resolvedLayout} suggestions={suggestions} />
      <TextFields {...section} />
      {/* #392 段 3: 2 つ以上のビジュアルの順序・削除・2 つ目以降の図の編集（単一ビジュアルでは出ない） */}
      <FigureList slide={section.slide} onChange={section.onChange} />
      <DiagramSection {...section} />
      <TableSection {...section} />
      <CodeSection {...section} />
      <LayoutBlockSection {...section} />
      <ImageSection {...section} />
      <MarksSection {...section} />
      <SettingsSection {...section} />
    </div>
  );
}
