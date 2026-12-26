/**
 * ImageMarkPad.tsx — an image in the slide form with its red circles / boxes on it (#989): drag one to move it, drag
 * its corner to resize it. The picture is shown as it is drawn on the slide (same crop), because a mark's place
 * is a percentage of the drawn picture. The slide changes once, when the pointer is released.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FigureMark, ImageBlock } from "../../engine/slide-schema";
import { dragMark, type PercentBox } from "../../engine/figure-mark-edit";
import { imageObjectFit } from "../../engine/visual-placement";

const boxOf = (m: FigureMark): PercentBox | null =>
  m.x !== undefined && m.y !== undefined && m.w !== undefined && m.h !== undefined ? { x: m.x, y: m.y, w: m.w, h: m.h } : null;

interface Drag { index: number; mode: "move" | "resize"; x: number; y: number; base: PercentBox; box: PercentBox }
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export default function ImageMarkPad({ image, aspect, marks, onMark }: { image: ImageBlock; aspect: number | undefined; marks: readonly FigureMark[]; onMark: (index: number, mark: FigureMark) => void }) {
  const { t } = useTranslation();
  const pad = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  const moved = (e: React.PointerEvent): PercentBox | null => {
    const r = pad.current?.getBoundingClientRect();
    if (!drag || !r || r.width === 0 || r.height === 0) return null;
    return dragMark(drag.mode, drag.base, ((e.clientX - drag.x) / r.width) * 100, ((e.clientY - drag.y) / r.height) * 100);
  };
  const start = (e: React.PointerEvent, index: number, mode: Drag["mode"], base: PercentBox) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ index, mode, x: e.clientX, y: e.clientY, base, box: base });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const box = moved(e);
    if (drag && box) setDrag({ ...drag, box });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const box = moved(e);
    if (drag && box && (e.clientX !== drag.x || e.clientY !== drag.y)) onMark(drag.index, { ...marks[drag.index], ...box });
    setDrag(null);
  };

  return (
    <div
      ref={pad}
      data-mark-pad=""
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      className="relative w-full max-w-md overflow-hidden rounded border border-edge touch-none select-none"
      style={aspect ? { aspectRatio: aspect } : undefined}
    >
      <img src={image.src} alt={image.alt} draggable={false} className={aspect ? "absolute inset-0 w-full h-full" : "block w-full"} style={{ objectFit: imageObjectFit(image) }} />
      {marks.map((mark, i) => {
        const own = boxOf(mark);
        if (!own) return null;
        const box = drag?.index === i ? drag.box : own;
        return (
          <div
            key={i}
            role="button"
            tabIndex={0}
            data-mark-box={i}
            title={t("slideForm.marks.drag")}
            aria-label={`${t(`slideForm.marks.${mark.shape}`)} ${mark.label ?? i + 1}`}
            onPointerDown={(e) => start(e, i, "move", own)}
            onKeyDown={(e) => {
              const d = ARROWS[e.key];
              if (!d) return;
              e.preventDefault();
              onMark(i, { ...mark, ...dragMark(e.shiftKey ? "resize" : "move", own, d[0], d[1]) });
            }}
            className="absolute border-[3px] border-danger cursor-move"
            style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`, borderRadius: mark.shape === "circle" ? "50%" : 6 }}
          >
            <span data-mark-corner={i} onPointerDown={(e) => start(e, i, "resize", own)} className="absolute -right-1.5 -bottom-1.5 w-3 h-3 rounded-sm bg-danger cursor-nwse-resize" />
          </div>
        );
      })}
    </div>
  );
}
