/**
 * SlideList.tsx — Slide thumbnail list using the same SlideCard as the preview.
 */

import { findSlideLayout } from "../engine/body-arrange-layout";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";
import { autoSelectLayout } from "../engine/template-loader";
import { buildCatalog } from "../engine/template-catalog";
import { SlideCard } from "./SlidePreview";
import { slideSizeOf } from "./slide-size";
import { slideNumberFor } from "../engine/slide-number";
import SlideMemoComposer from "./SlideMemoComposer";
import { useMemoDraft } from "./useMemoDraft";

const THUMB_SCALE = 15;

interface SlideListProps {
  /** 呼び出し側（App）が materializeDerivedSlides 済みの表示用 deck を渡す（#275）— 目次/章扉の
   *  派生内容が右プレビュー・PPTX/HTML export と一致する。materialize は 1:1（枚数不変）なので
   *  activeIndex/selected の index はそのまま使える。 */
  deck: DeckIR | null;
  template: TemplateData | null;
  activeIndex: number;
  /** Highlighted multi-selection (focused = activeIndex). */
  selected?: Set<number>;
  onSelect: (index: number, mods?: { shift?: boolean; meta?: boolean }) => void;
  /** Per-slide structure ops (undo-able). Omitted / disabled → controls hidden (e.g. collab observe-only).
   *  "Add" lives in the panel header (App), not here. */
  onDelete?: (index: number) => void;
  onDuplicate?: (index: number) => void;
  /** Drag-reorder: move slide `from` → position `to`. Omitted / disabled → drag off (e.g. collab). */
  onMove?: (from: number, to: number) => void;
  disabled?: boolean;
  /** #407: slides the AI just changed — briefly ringed, and the first is scrolled into view. */
  flash?: ReadonlySet<number>;
  /** #862: slides with open request memos for the AI → their texts (ai-hub-view.ts memoBadges). */
  memos?: ReadonlyMap<number, string[]>;
  /** The memo badge was clicked (App: select the slide + open the ✨ AI panel, where memos are read and removed). */
  onOpenMemo?: (index: number) => void;
  /** #862: the host doc this list mirrors — a memo can be written from a thumbnail. undefined = a local / unconnected
   *  deck the AI can't see → no memo button. Independent of `disabled`: the edit lock is about the slides, not memos. */
  memoDocId?: string;
  onAddMemo?: (index: number, text: string) => Promise<boolean>;
}

export default function SlideList({
  deck,
  template,
  activeIndex,
  selected,
  onSelect,
  onDelete,
  onDuplicate,
  onMove,
  disabled,
  flash,
  memos,
  onOpenMemo,
  memoDocId,
  onAddMemo,
}: SlideListProps) {
  const { t } = useTranslation();
  const catalog = useMemo(() => (template ? buildCatalog(template) : undefined), [template]);
  const memoDraft = useMemoDraft(memoDocId, deck);
  // Drag-reorder via POINTER events (NOT native HTML5 DnD — unreliable in the Tauri webviews: WebKitGTK
  // on Linux, WKWebView on macOS). `insIdx` = the 0..N INSERTION gap (PowerPoint-style: an indicator line
  // shows exactly where the slide lands, above/below the hovered slide's midpoint). The live drag lives
  // in a ref so pointerup reads the final gap without a stale closure.
  const slideCount = deck?.slides.length ?? 0;
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [insIdx, setInsIdx] = useState<number | null>(null);
  const dragRef = useRef<{ from: number; ins: number; active: boolean } | null>(null);
  const justDragged = useRef(false); // swallow the click that follows a real drag (else it re-selects a stale idx)
  const canDrag = !disabled && !!onMove;
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = flash ? Math.min(...flash) : undefined;
    if (first === undefined) return;
    listRef.current?.querySelector(`[data-slide-idx="${first}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [flash]);

  const startDrag = (e: React.PointerEvent, from: number) => {
    if (!canDrag || e.button !== 0) return;
    const startY = e.clientY;
    dragRef.current = { from, ins: from, active: false };
    const onMovePtr = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.active) {
        if (Math.abs(ev.clientY - startY) < 5) return; // below the threshold it's still a click, not a drag
        d.active = true;
        setDragIdx(from);
      }
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest("[data-slide-idx]") as HTMLElement | null;
      if (el) {
        const idx = Number(el.dataset.slideIdx);
        const r = el.getBoundingClientRect();
        d.ins = ev.clientY < r.top + r.height / 2 ? idx : idx + 1; // drop before/after by the midpoint
        setInsIdx(d.ins);
      }
    };
    const onUpPtr = () => {
      window.removeEventListener("pointermove", onMovePtr);
      window.removeEventListener("pointerup", onUpPtr);
      const d = dragRef.current;
      dragRef.current = null;
      if (d?.active) {
        justDragged.current = true; // the trailing click must not also fire onSelect
        // Insertion gap → final index: removing `from` shifts everything after it down by one.
        const to = d.ins > d.from ? d.ins - 1 : d.ins;
        if (to !== d.from && to >= 0 && to < slideCount) onMove?.(d.from, to);
      }
      setDragIdx(null);
      setInsIdx(null);
    };
    window.addEventListener("pointermove", onMovePtr);
    window.addEventListener("pointerup", onUpPtr);
  };
  // Show the indicator at a gap unless dropping there is a no-op (right where the slide already is).
  const showBar = (gap: number) => canDrag && dragIdx !== null && insIdx === gap && gap !== dragIdx && gap !== dragIdx + 1;
  const cardW = slideSizeOf(template).w * THUMB_SCALE; // thumbnail px width — the insertion indicator and the memo match it
  const insertionBar = (
    <div className="pointer-events-none flex items-center gap-1 my-0.5" style={{ width: cardW }} aria-hidden>
      <div className="w-2 h-2 rounded-full bg-accent shrink-0" />
      <div className="h-[3px] flex-1 rounded-full bg-accent" />
    </div>
  );

  const canMemo = !!memoDocId && !!onAddMemo;
  const draft = canMemo ? memoDraft.draft : null;
  const composer = draft && (
    <SlideMemoComposer key="memo" draft={draft} width={cardW} onText={memoDraft.setText} onClose={memoDraft.close}
      onSubmit={async (index, text) => {
        const ok = await onAddMemo!(index, text);
        if (ok) memoDraft.close(draft.id);
        return ok;
      }} />
  );

  if (!deck || deck.slides.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-faint text-xs p-2">
        {t("preview.noSlides")}
      </div>
    );
  }

  return (
    // select-none: thumbnails aren't selectable text, so Shift/⌘-click multi-select
    // doesn't drag a blue text-selection highlight along with it.
    <div ref={listRef} className={`h-full overflow-auto p-2 flex flex-col gap-2 items-center select-none ${dragIdx !== null ? "cursor-grabbing" : ""}`}>
      {[...(draft?.index === null ? [composer] : []), ...deck.slides.flatMap((slide, i) => {
        // ALWAYS via autoSelectLayout — it honors a valid pinned name but degrades one this template
        // lacks to a real layout (else a canonical-pinned cover on an alien master = blank thumbnail).
        const layoutName = autoSelectLayout(slide, i, deck.slides.length, catalog);
        const layout = template ? findSlideLayout(template, slide, layoutName) : undefined; // #855: arranged

        const memo = memos?.get(i);
        const showOps = !disabled && (onDuplicate || onDelete);
        const hoverButton = "w-6 h-6 flex items-center justify-center rounded bg-surface/90 border border-edge text-fg2 text-[11px] leading-none";
        return [
          <Fragment key={i}>
            {showBar(i) && insertionBar}
            <div
              data-slide-idx={i}
              className={`flex flex-col items-center transition-[transform,opacity] duration-150 ${canDrag ? "cursor-grab" : ""} ${dragIdx === i ? "opacity-40 scale-95" : ""}`}
              title={canDrag ? t("slideList.dragToReorder") : undefined}
              onPointerDown={canDrag ? (e) => startDrag(e, i) : undefined}
              onClickCapture={(e) => { if (justDragged.current) { justDragged.current = false; e.stopPropagation(); } }} // swallow the post-drag click
            >
              <div className={`relative group rounded transition-shadow duration-300 ${flash?.has(i) ? "ring-2 ring-warn ring-offset-2 ring-offset-void" : ""}`}>
                <SlideCard
                slide={slide}
                slideIndex={i}
                totalSlides={deck.slides.length}
                layout={layout}
                masterBgColor={template?.masterBgColor ?? "FFFFFF"}
                masterBackgroundImage={template?.masterBackgroundImage}
                masterBackgroundGradient={template?.masterBackgroundGradient}
                masterDecorations={template?.masterDecorations}
                masterStaticTexts={template?.masterStaticTexts}
                themeColors={template?.themeColors}
                themeFonts={template?.themeFonts}
                scale={THUMB_SCALE}
                slideNumber={slideNumberFor(template, catalog, layoutName, i)}
                slideSize={template?.slideSize}
                isActive={activeIndex === i}
                selected={selected?.has(i)}
                onClick={(e) => onSelect(i, { shift: e.shiftKey, meta: e.metaKey || e.ctrlKey })}
              />
              {(showOps || canMemo) && (
                // Per-slide hover controls — stopPropagation so a control click doesn't also select.
                <div className="absolute top-1 right-1 flex gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  {canMemo && (
                    <button
                      type="button"
                      data-testid="slide-memo-write"
                      onClick={(e) => { e.stopPropagation(); memoDraft.open(i); }}
                      title={t("slideList.memoWrite")}
                      aria-label={t("slideList.memoWrite")}
                      className={`${hoverButton} hover:bg-accent hover:text-on-accent`}
                    >
                      💬
                    </button>
                  )}
                  {showOps && onDuplicate && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onDuplicate(i); }}
                      title={t("slideList.duplicateSlide")}
                      className={`${hoverButton} hover:bg-accent hover:text-on-accent`}
                    >
                      ⧉
                    </button>
                  )}
                  {showOps && onDelete && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onDelete(i); }}
                      title={t("slideList.deleteSlide")}
                      className={`${hoverButton} hover:bg-danger hover:text-on-fill`}
                    >
                      🗑
                    </button>
                  )}
                </div>
              )}
              </div>
              <div className="relative mt-0.5 flex">
                <span className="text-[11px] text-faint">{i + 1}</span>
                {memo && (
                  // Beside the number, not on the thumbnail: a corner badge hides the start of the title.
                  <button
                    type="button"
                    data-testid="slide-memo-badge"
                    onClick={(e) => { e.stopPropagation(); onOpenMemo?.(i); }}
                    title={memo.map((m) => `・${m}`).join("\n")}
                    aria-label={t("slideList.memoBadge", { count: memo.length })}
                    className="absolute left-full top-1/2 -translate-y-1/2 ml-1.5 h-6 px-1 flex items-center gap-0.5 rounded bg-surface border border-accent text-fg2 hover:bg-accent hover:text-on-accent text-[11px] leading-none"
                  >
                    💬{memo.length > 1 && <span className="tabular-nums">{memo.length}</span>}
                  </button>
                )}
              </div>
            </div>
          </Fragment>,
          // Outside the draggable card (selecting text must not start a slide drag), and a keyed sibling of the slides:
          // when the AI inserts a slide the same field moves — a remount would steal the focus and lose the caret.
          ...(draft?.index === i ? [composer] : []),
        ];
      })]}
      {showBar(slideCount) && insertionBar}
    </div>
  );
}
