/**
 * LayoutBlockSection.tsx — the slide form's ```layout blocks (cards etc.): the text of each card (#993). A block
 * the parser cannot fully read, or one without text, stays a line that leads to its Markdown.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FigureBlock } from "../../engine/slide-schema";
import { updateFigure } from "../../engine/slide-figure-edit";
import { layoutTextFields, setLayoutText, type LayoutTextField } from "../../engine/layout-block-text";
import { isImeKey } from "../ime";
import FigureGuides from "./FigureGuides";
import { figuresOf } from "./figure-summary";
import type { SectionProps } from "./section";

type CodeBlock = Extract<FigureBlock, { kind: "code" }>;
type Props = Pick<SectionProps, "slide" | "onChange" | "onEditMarkdown">;

export default function LayoutBlockSection({ slide, onChange, onEditMarkdown }: SectionProps) {
  return (
    <>
      {figuresOf(slide, "layoutBlock").map(({ figure, block }) => block.kind === "code" && (
        <LayoutTexts key={figure} slide={slide} figure={figure} block={block} onChange={onChange} onEditMarkdown={onEditMarkdown} />
      ))}
    </>
  );
}

/** Split `items` where `key` changes. */
function runsBy<T>(items: readonly T[], key: (x: T) => unknown): T[][] {
  const out: T[][] = [];
  for (const x of items) {
    const last = out[out.length - 1];
    if (last && key(last[0]) === key(x)) last.push(x);
    else out.push([x]);
  }
  return out;
}

function LayoutTexts({ slide, figure, block, onChange, onEditMarkdown }: Props & { figure: number; block: CodeBlock }) {
  const { t } = useTranslation();
  // The fields as last typed; read again only when the source changed from outside (undo, the AI).
  const [typed, setTyped] = useState(() => ({ src: block.content, fields: layoutTextFields(block.content) }));
  const fields = typed.src === block.content ? typed.fields : layoutTextFields(block.content);
  if (!fields?.length) return <FigureGuides figures={[{ figure, block }]} onEditMarkdown={onEditMarkdown} />;

  const write = (f: LayoutTextField, text: string) => {
    const next = setLayoutText(block.content, fields, fields.indexOf(f), text);
    if (!next) return;
    setTyped(next);
    if (next.src !== block.content) onChange(updateFigure(slide, figure, { ...block, content: next.src }));
  };
  const texts = (group: LayoutTextField[]) => runsBy(group, (f) => f.element).map((parts) => {
    const heading = parts[0].tag !== "p";
    const name = t(heading ? "slideForm.layoutBlock.heading" : "slideForm.layoutBlock.body");
    return (
      <div key={parts[0].element}>
        <div className="text-[11px] text-muted">{name}{parts.length > 1 && ` ${t("slideForm.layoutBlock.parts")}`}</div>
        {parts.map((f, k) => (
          <textarea
            key={k}
            aria-label={parts.length > 1 ? `${name} ${k + 1}` : name}
            value={f.text}
            onChange={(e) => write(f, e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !isImeKey(e.nativeEvent)) e.preventDefault(); }}
            rows={heading || parts.length > 1 ? 1 : 2}
            className={`block w-full mt-0.5 px-2 py-1.5 bg-field border border-edge rounded text-sm text-fg resize-y ${f.bold ? "font-bold" : ""} ${f.italic ? "italic" : ""}`}
          />
        ))}
      </div>
    );
  });

  return (
    <div data-notation="layoutBlock" data-figure={figure} data-form="edit" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-fg2">{t("slideForm.layoutBlock.label")}</span>
        <button
          type="button"
          onClick={() => onEditMarkdown?.({ id: "layoutBlock", figure })}
          title={t("slideForm.layoutBlock.editTitle")}
          className="shrink-0 px-2 py-1 rounded border border-edge bg-field text-fg2 hover:border-accent/60"
        >
          {t("slideForm.guide.edit")}
        </button>
      </div>
      {runsBy(fields, (f) => f.card).map((group) => group[0].card === undefined
        ? <div key={`e${group[0].element}`} className="flex flex-col gap-1.5">{texts(group)}</div>
        : (
          <div key={`c${group[0].card}`} className="p-2.5 rounded-lg border border-edge bg-panel flex flex-col gap-1.5">
            <div className="text-xs font-semibold text-fg">{t("slideForm.layoutBlock.card", { n: group[0].card })}</div>
            {texts(group)}
          </div>
        ))}
    </div>
  );
}
