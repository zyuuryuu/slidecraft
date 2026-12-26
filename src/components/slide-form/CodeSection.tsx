/** CodeSection.tsx — the slide form's code / log blocks: the language and the text of each one (#989). */
import { useTranslation } from "react-i18next";
import type { CodeBlock, FigureBlock } from "../../engine/slide-schema";
import { codeContent, codeLang } from "../../engine/code-edit";
import { updateFigure } from "../../engine/slide-figure-edit";
import { figuresOf } from "./figure-summary";
import { FORM_INPUT, FORM_LABEL } from "./form-styles";
import type { SectionProps } from "./section";
import { useDraft } from "./use-draft";

function CodeField({ code, onCode }: { code: CodeBlock; onCode: (patch: Partial<CodeBlock>) => void }) {
  const { t } = useTranslation();
  const lang = useDraft(code.lang ?? "", (text) => {
    const v = codeLang(text);
    if (v !== null && v !== (code.lang ?? "")) onCode({ lang: v || undefined });
    return v;
  });
  const content = useDraft(code.content, (text) => {
    const v = codeContent(text);
    if (v !== null && v !== code.content) onCode({ content: v });
    return v;
  });
  return (
    <>
      <div className="flex items-center gap-2">
        <span className={`${FORM_LABEL} flex-1`}>{t("slideForm.code.content")}</span>
        <label className="flex items-center gap-1 text-[10px] text-faint">
          {t("slideForm.code.lang")}
          <input value={lang.text} onChange={(e) => lang.onText(e.target.value)} onBlur={lang.reset} placeholder={t("slideForm.code.langPlaceholder")} className={`${FORM_INPUT} w-28`} />
        </label>
      </div>
      {lang.refused && <div role="alert" className="text-xs text-danger-soft">{t("slideForm.code.reserved", { lang: lang.text.trim() })}</div>}
      <textarea
        aria-label={t("slideForm.code.content")}
        value={content.text}
        onChange={(e) => content.onText(e.target.value)}
        rows={Math.min(16, Math.max(4, content.text.split("\n").length + 1))}
        spellCheck={false}
        className="w-full px-2 py-1.5 bg-field border border-edge rounded text-xs text-fg font-mono resize-y"
      />
      {content.refused && <div role="alert" className="text-xs text-danger-soft">{t("slideForm.code.fence")}</div>}
    </>
  );
}

export default function CodeSection({ slide, onChange }: SectionProps) {
  return (
    <>
      {figuresOf(slide, "code").map(({ figure, block }) => (
        <div key={figure} data-notation="code" data-figure={figure} data-form="edit" className="flex flex-col gap-1">
          <CodeField code={block as FigureBlock & { kind: "code" }} onCode={(patch) => onChange(updateFigure(slide, figure, { ...block, ...patch } as FigureBlock))} />
        </div>
      ))}
    </>
  );
}
