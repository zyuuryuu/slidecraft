/**
 * ImageSection.tsx — the slide form's image block. The body figure isn't a text field, so the form reflects
 * it as a thumbnail + a remove (delete → the body reverts to an editable field) and its size / position.
 * Replace = paste/drop another image. A 2nd+ body image is listed as a GuideRow.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { slideImagePlaceholder, slideImageEditGeometry, SLIDE_IN } from "../../engine/visual-placement";
import { removeFirstImage } from "../../engine/slide-figure-edit";
import FigureGuides from "./FigureGuides";
import { figuresOf } from "./figure-summary";
import { placeholderLabel } from "./placeholder-label";
import type { SectionProps } from "./section";

export default function ImageSection({ slide, layout, onChange, onEditMarkdown }: SectionProps) {
  const { t } = useTranslation();
  const [aspectLock, setAspectLock] = useState(true); // resize keeps the image's aspect ratio (案B)
  const bodyImages = figuresOf(slide, "image");
  const first = bodyImages[0]?.figure ?? -1; // -1 = a behind image (not a body visual)
  // The placeholder the (first) image is drawn in (placed as the export does) — so the form can say WHICH.
  const imagePh = slide.image && !slide.image.behind && layout ? slideImagePlaceholder(slide, layout.placeholders) : undefined;
  // Fine-tune geometry (案B): the manual rect override, else the resolved placeholder box (a behind
  // image rides the SAME box as a body figure — normal size, just at the back). Editing promotes to rect.
  // The SAME edit geometry the preview drag uses (slideImageEditGeometry — front and behind, #122 / R8).
  const imgGeom = slideImageEditGeometry(slide, layout?.placeholders ?? []);
  const imgBox = imgGeom?.box;
  const imgAspect = imgGeom?.aspect;
  const updateImageRect = (k: "x" | "y" | "w" | "h", val: number) => {
    if (!slide.image || !imgBox || !Number.isFinite(val)) return;
    // W/H must stay positive and X/Y non-negative — a 0/negative dimension makes the image invisible in
    // preview AND emits a broken 0×0 <p:pic> (the drag path already guards this via dragImageRect's MIN).
    const v = k === "w" || k === "h" ? Math.max(0.1, val) : Math.max(0, val);
    let next = { ...(slide.image.rect ?? imgBox), [k]: v };
    if (aspectLock && imgAspect && imgAspect > 0) {
      if (k === "w") next = { ...next, h: v / imgAspect };
      else if (k === "h") next = { ...next, w: v * imgAspect };
    }
    onChange({ ...slide, image: { ...slide.image, rect: next } });
  };
  // Size SLIDER: scale the image to width `w` (aspect-locked), keeping its CENTER fixed so it grows/
  // shrinks in place. Clamped onto the slide. The numeric X/Y/W/H stay for precision.
  const updateImageSize = (w: number) => {
    if (!slide.image || !imgBox || !Number.isFinite(w)) return;
    const nw = Math.max(0.3, Math.min(w, SLIDE_IN.w));
    const nh = imgAspect && imgAspect > 0 ? nw / imgAspect : imgBox.h * (nw / imgBox.w);
    const cx = imgBox.x + imgBox.w / 2, cy = imgBox.y + imgBox.h / 2;
    const rect = {
      x: Math.min(Math.max(0, cx - nw / 2), Math.max(0, SLIDE_IN.w - nw)),
      y: Math.min(Math.max(0, cy - nh / 2), Math.max(0, SLIDE_IN.h - nh)),
      w: nw,
      h: nh,
    };
    onChange({ ...slide, image: { ...slide.image, rect } });
  };
  const toggleImageFit = () =>
    slide.image && onChange({ ...slide, image: { ...slide.image, fit: slide.image.fit === "cover" ? "contain" : "cover" } });
  const resetImageRect = () => {
    if (!slide.image) return;
    const img = { ...slide.image };
    delete img.rect;
    onChange({ ...slide, image: img });
  };
  // Switch between a backmost layer (最背面, behind existing content, full-slide default) and a body
  // figure that occupies its placeholder. Clears the manual rect so each mode gets its natural box.
  const toggleImageBehind = () => {
    if (!slide.image) return;
    const img = { ...slide.image };
    delete img.rect;
    if (img.behind) delete img.behind;
    else { img.behind = true; img.fit = "cover"; }
    onChange({ ...slide, image: img });
  };

  return (
    <>
      {slide.image && (
        <div data-notation="image" data-figure={first >= 0 ? first : undefined} data-form="edit" className="border border-edge rounded p-2 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <img src={slide.image.src} alt={slide.image.alt} className="w-16 h-12 object-contain bg-field rounded shrink-0" />
            <div className="flex-1 min-w-0 text-xs">
              <div className="text-fg2">{t("slideEditor.image")}{slide.image.alt ? ` — ${slide.image.alt}` : ""}</div>
              {/* WHERE it sits: a backmost layer (最背面, behind the content) or WHICH placeholder it fills. */}
              <div className="truncate text-faint" title={t("slideEditor.replaceByPasteDrop")}>
                {slide.image.behind
                  ? t("slideEditor.backmostLayer")
                  : imagePh ? t("slideEditor.boundToPlaceholder", { label: placeholderLabel(imagePh.idx, layout), idx: imagePh.idx }) : t("slideEditor.replaceByPasteDrop")}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChange(removeFirstImage(slide))}
              title={t("slideEditor.deleteImage")}
              className="w-6 h-6 flex items-center justify-center rounded bg-field border border-edge text-fg2 hover:bg-danger hover:text-on-fill text-xs shrink-0"
            >
              🗑
            </button>
          </div>

          {/* Size SLIDER — the primary size control (numeric is fiddly); scales in place, aspect-locked. */}
          {imgBox && (
            <div className="flex items-center gap-2 text-[11px] text-faint">
              <span className="shrink-0">{t("slideEditor.size")}</span>
              <input
                type="range"
                min={0.5}
                max={Number(SLIDE_IN.w.toFixed(2))}
                step={0.05}
                value={Number(imgBox.w.toFixed(2))}
                onChange={(e) => updateImageSize(e.target.valueAsNumber)}
                title={t("slideEditor.sizeSliderTitle")}
                className="flex-1 accent-accent"
              />
              <span className="shrink-0 w-12 text-right tabular-nums">{Math.round((imgBox.w / SLIDE_IN.w) * 100)}%</span>
            </div>
          )}

          {/* Position/size fine-tune (案B): X/Y/W/H in inches, contain/cover, aspect-lock, reset. */}
          {imgBox && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-faint">
              {(["x", "y", "w", "h"] as const).map((k) => (
                <label key={k} className="flex items-center gap-0.5" title={k === "w" ? t("slideEditor.width") : k === "h" ? t("slideEditor.height") : k === "x" ? t("slideEditor.left") : t("slideEditor.top")}>
                  <span className="uppercase">{k}</span>
                  <input
                    type="number"
                    step="0.05"
                    min={k === "w" || k === "h" ? 0.1 : 0}
                    value={Number(imgBox[k].toFixed(2))}
                    onChange={(e) => updateImageRect(k, e.target.valueAsNumber)}
                    className="w-14 px-1 py-0.5 bg-field border border-edge rounded text-fg text-[11px]"
                  />
                </label>
              ))}
              <span>inch</span>
              <button
                type="button"
                onClick={toggleImageBehind}
                title={slide.image.behind ? t("slideEditor.replaceIntoBodyTitle") : t("slideEditor.makeBackmostTitle")}
                className={`px-1.5 py-0.5 rounded border ${slide.image.behind ? "bg-accent border-accent text-on-accent" : "bg-field border-edge text-fg2 hover:border-accent/60"}`}
              >
                {slide.image.behind ? t("slideEditor.backmost") : t("slideEditor.bodyFrame")}
              </button>
              <button
                type="button"
                onClick={toggleImageFit}
                title={t("slideEditor.fitTitle")}
                className="px-1.5 py-0.5 rounded border border-edge bg-field text-fg2 hover:border-accent/60"
              >
                {slide.image.fit === "cover" ? `◱ ${t("slideEditor.fitCover")}` : `▭ ${t("slideEditor.fitContain")}`}
              </button>
              <label className="flex items-center gap-0.5 cursor-pointer" title={t("slideEditor.aspectLockTitle")}>
                <input type="checkbox" checked={aspectLock} onChange={(e) => setAspectLock(e.target.checked)} />
                {t("slideEditor.aspectLock")}
              </label>
              {slide.image.rect && (
                <button
                  type="button"
                  onClick={resetImageRect}
                  title={t("slideEditor.resetRectTitle")}
                  className="px-1.5 py-0.5 rounded border border-edge bg-field text-fg2 hover:border-accent/60"
                >
                  {slide.image.behind ? t("slideEditor.resetToDefault") : t("slideEditor.resetToFrame")}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <FigureGuides figures={bodyImages.slice(1)} onEditMarkdown={onEditMarkdown} />
    </>
  );
}
