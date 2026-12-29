/**
 * LayoutBlockSection.tsx — the slide form's ```layout blocks (cards etc.): the text of each card (#993)
 * its icons and colours, the cards themselves (#1002), and the numbers / box names of its `<diagram>`s (#1068). A block with a tag the parser cannot read stays a line that leads to its Markdown.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FigureBlock } from "../../engine/slide-schema";
import { updateFigure } from "../../engine/slide-figure-edit";
import { layoutTextFields, setLayoutText, type LayoutTextField } from "../../engine/layout-block-text";
import { addLayoutCard, deleteLayoutCard, layoutCards, MAX_COLUMNS, MIN_CARDS, moveLayoutCard, setLayoutColumns } from "../../engine/layout-block-cards";
import { layoutBlockDiagrams, setLayoutBlockDiagram } from "../../engine/layout-block-parse";
import { readChartTables } from "../../engine/chart-table-edit";
import { readDiagramTexts } from "../../engine/diagram-text-edit";
import { validateDiagramSource } from "../../engine/mermaid-to-diagram";
import { svgParts } from "../../engine/layout-block-svg-edit";
import { layoutLooks, type LayoutLook } from "../../engine/layout-block-look";
import { isImeKey } from "../ime";
import ChartTables from "./ChartTables";
import DiagramTexts from "./DiagramTexts";
import FigureGuides from "./FigureGuides";
import { figuresOf, figureSummary } from "./figure-summary";
import { ADD_BTN, ITEM, ItemButtons } from "./ItemList";
import { FORM_INPUT } from "./form-styles";
import LayoutLooks from "./LayoutLooks";
import type { SectionProps } from "./section";
import SvgParts from "./SvgParts";

type CodeBlock = Extract<FigureBlock, { kind: "code" }>;
type Props = Pick<SectionProps, "slide" | "context" | "onChange" | "onEditMarkdown">;

export default function LayoutBlockSection({ slide, context, onChange, onEditMarkdown }: SectionProps) {
  return (
    <>
      {figuresOf(slide, "layoutBlock").map(({ figure, block }) => block.kind === "code" && (
        <LayoutCards key={figure} slide={slide} context={context} figure={figure} block={block} onChange={onChange} onEditMarkdown={onEditMarkdown} />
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

/** One `<diagram>` of the block: its numbers or box names; a figure with neither is a line that says where to edit it. */
function BlockDiagram({ yaml, onYaml }: { yaml: string; onYaml: (yaml: string) => void }) {
  const { t } = useTranslation();
  const readable = !validateDiagramSource(yaml, "yaml");
  const chart = readable ? readChartTables(yaml) : null;
  const texts = readable && !chart ? readDiagramTexts(yaml) : null;
  if (chart) return <ChartTables source={yaml} chart={chart} onSource={onYaml} />;
  if (texts && texts.nodes.length > 0) return <DiagramTexts source={yaml} texts={texts} onSource={onYaml} />;
  return (
    <div className="flex items-baseline gap-2 text-xs text-fg2">
      <span className="font-semibold">{t("slideEditor.figureKind.diagram")}</span>
      <span className="flex-1 truncate">{figureSummary({ kind: "diagram", placeholderIdx: "1", yaml }, t)}</span>
      <span className="shrink-0 text-muted">{t("slideForm.layoutBlock.diagram")}</span>
    </div>
  );
}

/** One control of the block: a stretch of text, or something whose look can be picked. */
type Item = { start: number; card?: number; text?: LayoutTextField; look?: LayoutLook };

function LayoutCards({ slide, context, figure, block, onChange, onEditMarkdown }: Props & { figure: number; block: CodeBlock }) {
  const { t } = useTranslation();
  // The fields as last typed; read again only when the source changed from outside (undo, the AI).
  const [typed, setTyped] = useState(() => ({ src: block.content, fields: layoutTextFields(block.content) }));
  const fields = typed.src === block.content ? typed.fields : layoutTextFields(block.content);
  const looks = layoutLooks(block.content) ?? [];
  const diagrams = layoutBlockDiagrams(block.content);
  const drawn = svgParts(block.content);
  if (!fields || fields.length + looks.length + diagrams.length + drawn.length === 0) return <FigureGuides figures={[{ figure, block }]} onEditMarkdown={onEditMarkdown} />;

  const setSource = (content: string | null) => { if (content !== null && content !== block.content) onChange(updateFigure(slide, figure, { ...block, content })); };
  const { count = 0, deletable = [], columns } = layoutCards(block.content) ?? {};
  const items: Item[] = [...looks.map((look) => ({ start: look.start, card: look.card, look })), ...fields.map((text) => ({ start: text.start, card: text.card, text }))]
    .sort((a, b) => a.start - b.start);
  const write = (f: LayoutTextField, text: string) => {
    const next = setLayoutText(block.content, fields, fields.indexOf(f), text);
    if (!next) return;
    setTyped(next);
    setSource(next.src);
  };
  const texts = (group: LayoutTextField[]) => runsBy(group, (f) => f.element).map((parts) => {
    const drawing = parts[0].tag === "text";
    const heading = parts[0].tag !== "p" && !drawing;
    const name = t(drawing ? "slideForm.svgParts.text" : heading ? "slideForm.layoutBlock.heading" : "slideForm.layoutBlock.body");
    return (
      <div key={parts[0].element}>
        <div className="text-[11px] text-muted">{name}{parts.length > 1 && !drawing && ` ${t("slideForm.layoutBlock.parts")}`}</div>
        {parts.map((f, k) => (
          <textarea
            key={k}
            aria-label={parts.length > 1 ? `${name} ${k + 1}` : name}
            value={f.text}
            onChange={(e) => write(f, e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !isImeKey(e.nativeEvent)) e.preventDefault(); }}
            rows={heading || drawing || parts.length > 1 ? 1 : 2}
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
      {runsBy(items, (x) => x.card).map((group) => {
        const parts = (
          <>
            <LayoutLooks src={block.content} looks={group.flatMap((x) => x.look ?? [])} themeColors={context?.themeColors} onSource={setSource} />
            {texts(group.flatMap((x) => x.text ?? []))}
          </>
        );
        return group[0].card === undefined
          ? <div key={`e${group[0].start}`} className="flex flex-col gap-1.5">{parts}</div>
          : (
            <div key={`c${group[0].card}`} data-form-item="" className={`${ITEM} p-2.5 rounded-lg border border-edge bg-panel flex flex-col gap-1.5`}>
              <div className="flex items-center gap-1 text-xs font-semibold text-fg">
                <span className="flex-1">{t("slideForm.layoutBlock.card", { n: group[0].card })}</span>
                <ItemButtons
                  n={group[0].card}
                  count={count}
                  label={t("slideForm.layoutBlock.card", { n: group[0].card })}
                  blocked={!deletable[group[0].card - 1] ? t("slideForm.layoutBlock.minCards", { n: MIN_CARDS }) : undefined}
                  onMove={(n, by) => setSource(moveLayoutCard(block.content, n, by))}
                  onDelete={(n) => setSource(deleteLayoutCard(block.content, n))}
                />
              </div>
              {parts}
            </div>
          );
      })}
      {diagrams.map((yaml, i) => <BlockDiagram key={`d${i}`} yaml={yaml} onYaml={(next) => setSource(setLayoutBlockDiagram(block.content, i, next))} />)}
      {drawn.length > 0 && <SvgParts src={block.content} parts={drawn} themeColors={context?.themeColors} onSource={setSource} />}
      {count > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg2">
          <button type="button" className={ADD_BTN} onClick={() => setSource(addLayoutCard(block.content, { heading: t("slideForm.layoutBlock.heading"), body: t("slideForm.layoutBlock.body") }))}>
            {t("slideForm.group.add.card")}
          </button>
          {columns !== undefined && (
            <label className="flex items-center gap-1.5">
              {t("slideForm.layoutBlock.columns")}
              <select value={columns} onChange={(e) => setSource(setLayoutColumns(block.content, Number(e.target.value)))} className={FORM_INPUT}>
                {Array.from({ length: Math.max(MAX_COLUMNS, columns) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
