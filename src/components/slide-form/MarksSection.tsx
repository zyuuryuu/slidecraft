/**
 * MarksSection.tsx — the slide form's red circles / boxes (`<!-- mark: … -->`) over a diagram or an image (#989): add
 * one, choose the diagram box it points at, or place it on the picture. A table's marks are edited with its
 * cells (TableSection).
 */
import { useTranslation } from "react-i18next";
import type { FigureBlock, FigureMark, ImageBlock } from "../../engine/slide-schema";
import { slideFigures } from "../../engine/slide-figures";
import { drawnImage, figureRegions, imageRect, resolvedImageAspect } from "../../engine/visual-placement";
import { markableNodes, NEW_MARK_BOX, setFigureMarks, type PercentBox } from "../../engine/figure-mark-edit";
import ImageMarkPad from "./ImageMarkPad";
import MarkList, { AddMarkButtons } from "./MarkList";
import { figureLabel } from "./figure-summary";
import { FORM_INPUT, FORM_LABEL } from "./form-styles";
import type { SectionProps } from "./section";

const SIDES = ["x", "y", "w", "h"] as const;

/** A mark's place as four numbers (percent of the figure). */
function PercentInputs({ mark, onMark }: { mark: FigureMark; onMark: (m: FigureMark) => void }) {
  const { t } = useTranslation();
  return (
    <span className="flex flex-wrap items-center gap-1 text-[10px] text-faint">
      {SIDES.map((k) => (
        <label key={k} className="flex items-center gap-0.5">
          {t(`slideForm.marks.${k}`)}
          <input
            type="number"
            step={1}
            min={k === "w" || k === "h" ? 1 : 0}
            max={100}
            value={mark[k] ?? ""}
            onChange={(e) => {
              const v = e.target.valueAsNumber;
              if (Number.isFinite(v) && (k === "x" || k === "y" ? v >= 0 : v > 0) && v <= 100) onMark({ ...mark, [k]: v } satisfies Partial<PercentBox>);
            }}
            className="w-14 px-1 py-0.5 bg-field border border-edge rounded text-fg text-[10px]"
          />
        </label>
      ))}
      %
    </span>
  );
}

/** The drawn picture's width / height: its frame on this layout when it is cropped to it, else its own. */
function drawnAspect(slide: SectionProps["slide"], layout: SectionProps["layout"], figure: number | undefined, image: ImageBlock): number | undefined {
  const region = figure === undefined || !layout ? undefined : figureRegions(slide, layout.placeholders)[figure];
  const box = region && imageRect(image, region.ph);
  const rect = box && drawnImage(image, box).rect;
  return rect && rect.h > 0 ? rect.w / rect.h : resolvedImageAspect(image);
}

export default function MarksSection({ slide, layout, onChange }: SectionProps) {
  const { t } = useTranslation();
  const figures = slideFigures(slide);

  const field = (figure: number | undefined, f: FigureBlock) => {
    if (f.kind === "code" || f.kind === "table") return null;
    const marks = f.marks ?? [];
    const image = f.kind === "image" ? f : undefined;
    const nodes = image ? [] : markableNodes(f);
    if (marks.length === 0 && !image && nodes.length === 0) return null; // a diagram without boxes has nothing to point at
    const setMarks = (next: readonly FigureMark[]) => onChange(setFigureMarks(slide, figure, next));
    const add = (shape: FigureMark["shape"]) => {
      const free = nodes.find((n) => !marks.some((m) => m.node === n.id)) ?? nodes[0];
      setMarks([...marks, image ? { shape, ...NEW_MARK_BOX } : { shape, node: free.id }]);
    };
    return (
      <div key={figure ?? "behind"} data-marks-for={figure ?? "behind"} className="border border-edge rounded p-2 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`${FORM_LABEL} flex-1`}>{t("slideForm.marks.label")} — {figures.length > 1 && figure !== undefined ? `${figure + 1}. ` : ""}{figureLabel(f, t)}</span>
          {/* A mark on the backmost image is not drawn, so none can be added there. */}
          {figure !== undefined && (image || nodes.length > 0) && <AddMarkButtons onAdd={add} />}
        </div>
        {image && marks.length > 0 && (
          <ImageMarkPad image={image} aspect={drawnAspect(slide, layout, figure, image)} marks={marks} onMark={(i, m) => setMarks(marks.map((x, k) => (k === i ? m : x)))} />
        )}
        <MarkList
          figure={figure}
          marks={marks}
          onMarks={setMarks}
          target={(mark, set) => {
            if (mark.x !== undefined) return <PercentInputs mark={mark} onMark={set} />;
            const known = nodes.some((n) => n.id === mark.node);
            if (nodes.length === 0) return <span className="text-danger-soft">{t("slideForm.marks.missing")}</span>;
            return (
              <>
                <select
                  aria-label={t("slideForm.marks.node")}
                  value={known ? mark.node : ""}
                  onChange={(e) => set({ shape: mark.shape, node: e.target.value, ...(mark.label ? { label: mark.label } : {}) })}
                  className={`${FORM_INPUT} max-w-48`}
                >
                  {!known && <option value="" disabled>{mark.node ?? "—"}</option>}
                  {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                </select>
                {!known && <span className="text-danger-soft">{t("slideForm.marks.missing")}</span>}
              </>
            );
          }}
        />
      </div>
    );
  };

  return (
    <>
      {figures.map((f, n) => field(n, f))}
      {slide.image?.behind && slide.image.marks?.length ? field(undefined, { kind: "image", ...slide.image }) : null}
    </>
  );
}
