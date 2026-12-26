/** DiagramTexts.tsx — #990: a diagram's box names, sub-labels and arrow labels as plain inputs (diagram-text-edit). */
import { useTranslation } from "react-i18next";
import { setDiagramText, type DiagramTextTarget, type DiagramTexts as Texts } from "../../engine/diagram-text-edit";
import { INPUT } from "./FieldTextarea";

const CARD = "bg-panel border border-edge rounded-lg px-2.5 pt-2 pb-2.5";
const GRID = "grid grid-cols-2 gap-x-2 gap-y-1.5 items-center";

export default function DiagramTexts({ source, texts, onSource }: { source: string; texts: Texts; onSource: (source: string) => void }) {
  const { t } = useTranslation();
  const input = (target: DiagramTextTarget, value: string, label: string) => (
    <textarea
      rows={value.split("\n").length}
      aria-label={label}
      value={value}
      onChange={(e) => onSource(setDiagramText(source, target, e.target.value))}
      className={`${INPUT} resize-none`}
    />
  );
  const nameOf = (id: string) => (texts.nodes.find((n) => n.id === id)?.label || id).replace(/\n/g, " ");
  return (
    <>
      {texts.nodes.length > 0 && (
        <div className={CARD}>
          <div className="text-xs font-semibold text-fg mb-1.5">{t("slideForm.diagram.boxes", { n: texts.nodes.length })}</div>
          <div className={GRID}>
            <div className="text-[11px] text-muted">{t("slideForm.diagram.name")}</div>
            <div className="text-[11px] text-muted">{t("slideForm.diagram.sublabel")}</div>
            {texts.nodes.flatMap((n, i) => [
              <div key={`l${i}`}>{input({ list: "nodes", index: i, key: "label" }, n.label, t("slideForm.diagram.nameOf", { n: i + 1 }))}</div>,
              <div key={`s${i}`}>{input({ list: "nodes", index: i, key: "sublabel" }, n.sublabel, t("slideForm.diagram.sublabelOf", { n: i + 1 }))}</div>,
            ])}
          </div>
        </div>
      )}
      {texts.edges.length > 0 && (
        <div className={CARD}>
          <div className="text-xs font-semibold text-fg mb-1.5">{t("slideForm.diagram.arrows", { n: texts.edges.length })}</div>
          <div className={GRID}>
            {texts.edges.flatMap((e, i) => {
              const ends = `${nameOf(e.from)} → ${nameOf(e.to)}`;
              return [
                <div key={`e${i}`} className="text-xs text-fg2 truncate" title={ends}>{ends}</div>,
                <div key={`t${i}`}>{input({ list: "edges", index: i, key: "label" }, e.label, ends)}</div>,
              ];
            })}
          </div>
        </div>
      )}
    </>
  );
}
