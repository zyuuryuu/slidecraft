/**
 * SlideEditPane.tsx — the left half of the one-slide view: the Form / Markdown switch and the editor it
 * selects. The form's "edit in Markdown" lines (#989) switch the view and put the caret on that part.
 */
import { useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { notationOffset, type NotationUse } from "../engine/slide-notations";
import MdAutoForm from "./MdAutoForm";
import SlideEditor from "./SlideEditor";
import SlideMarkdownEditor from "./SlideMarkdownEditor";

/** "auto" = the form generated from the Markdown itself (prototype). */
export type SlideEditView = "form" | "markdown" | "auto";

interface SlideEditPaneProps extends Omit<ComponentProps<typeof SlideEditor>, "slide" | "onEditMarkdown"> {
  /** undefined = no slide selected. */
  slide: ComponentProps<typeof SlideEditor>["slide"] | undefined;
  /** Remounts the editors when the selected slide changes. */
  slideKey: number;
  /** The slide's Markdown as the serializer writes it. */
  md: string;
  view: SlideEditView;
  onViewChange: (view: SlideEditView) => void;
  onMdChange: (md: string) => void;
  /** An edit of the generated form (keeps an auto-picked layout auto). */
  onAutoFormChange: (md: string) => void;
}

export default function SlideEditPane({ slide, slideKey, md, view, onViewChange, onMdChange, onAutoFormChange, ...form }: SlideEditPaneProps) {
  const { t } = useTranslation();
  // Where the Markdown editor puts its caret when it opens; cleared once placed, so only the button jumps.
  const [caret, setCaret] = useState<number | null>(null);
  const editMarkdown = (use: NotationUse) => {
    if (!slide) return;
    setCaret(notationOffset(slide, md, use));
    onViewChange("markdown");
  };
  const tab = (v: SlideEditView, label: string, title?: string) => (
    <button
      title={title}
      onClick={() => onViewChange(v)}
      className={`px-2 py-0.5 rounded text-[11px] ${view === v ? "bg-accent text-on-accent" : "bg-field text-muted hover:text-fg"}`}
    >
      {label}
    </button>
  );

  return (
    <>
      <div className="px-3 py-1 bg-panel text-xs text-muted border-b border-edge flex items-center justify-between">
        {/* Show the resolved layout in the title ONLY in Markdown view — the form view's
            LAYOUT row already shows it (avoid duplicating the layout name). */}
        <span>{t("panel.slideEditor")}{view === "markdown" && form.resolvedLayout ? ` — ${form.resolvedLayout}` : ""}</span>
        <div className="flex items-center gap-0.5">
          {tab("form", t("app.viewForm"))}
          {tab("markdown", t("app.viewMarkdown"))}
          {tab("auto", t("app.viewAutoForm"), t("app.viewAutoFormTitle"))}
        </div>
      </div>
      <div className="flex-1 min-h-0 bg-canvas">
        {!slide ? (
          <div className="h-full flex items-center justify-center text-faint text-sm">
            {t("preview.selectSlide")}
          </div>
        ) : view === "markdown" ? (
          <SlideMarkdownEditor key={slideKey} md={md} onChange={onMdChange} caret={caret} onCaretPlaced={() => setCaret(null)} />
        ) : view === "auto" ? (
          <MdAutoForm key={slideKey} md={md} onChange={onAutoFormChange} autoLayout={slide.layout === "auto" ? form.resolvedLayout : undefined} />
        ) : (
          <SlideEditor key={slideKey} slide={slide} onEditMarkdown={editMarkdown} {...form} />
        )}
      </div>
    </>
  );
}
