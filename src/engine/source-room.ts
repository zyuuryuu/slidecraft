/**
 * source-room.ts — a `Source:` row on a template without a box for it is drawn right under the content area
 * (field-rescue). Company templates often have their footer rule just below that area, so the note stood on the rule.
 * The content area gives up a little of its height and the note moves up with its lower edge. The layout is rewritten
 * A template that draws a card behind the text has its note right under that card, not on the card's lower edge.
 * The layout is rewritten for that slide only (body-arrange-layout.arrangedLayout, R8); any other slide keeps the SAME
 * object. Pure (R2).
 */
import type { SlideIR } from "./slide-schema";
import type { LayoutInfo } from "./template-loader";
import { fieldSlotOf } from "./field-rows";
import { withShapeXfrm } from "./ooxml-geom";
import { bodyPlaceholders, SLIDE_IN } from "./visual-placement";

/** What the content area gives up, and how much of it stands between its last line and the note (6pt of air in all). */
const ROOM_IN = 0.18;
const GAP_IN = 0.06;
const NOTE_ROOM_IN = 0.25; // a line of the note (field-rescue NOTE_H)
const EMU_PER_IN = 914400;
const emu = (inches: number) => Math.round(inches * EMU_PER_IN);

export function withSourceRoom<L extends Pick<LayoutInfo, "placeholders" | "sourceGap" | "sourceLeft">>(slide: SlideIR, layout: L): L {
  const row = slide.placeholders.find((c) => c.idx === "source");
  if (!row?.paragraphs.some((p) => p.segments.some((s) => s.text.trim())) || layout.placeholders.some((p) => fieldSlotOf(p) === "source")) return layout;
  const bodies = bodyPlaceholders(layout.placeholders);
  const low = Math.max(...bodies.map((p) => p.style.y + p.style.h));
  // A text inside a card of the template: the note stands under the card, and the text keeps its box.
  const panels = ((layout as Partial<LayoutInfo>).decorations ?? []).filter((d) => bodies.some((p) => d.w < p.style.w * 1.5 && d.y <= p.style.y && d.y + d.h >= p.style.y + p.style.h));
  if (panels.length > 0) return underPanels(layout, low, { left: Math.min(...panels.map((d) => d.x)), bottom: Math.max(...panels.map((d) => d.y + d.h)) });
  const cut = new Set(bodies.filter((p) => p.style.y + p.style.h > low - ROOM_IN && p.style.h > 1).map((p) => p.idx));
  if (cut.size === 0) return layout;
  return {
    ...layout,
    sourceGap: GAP_IN,
    placeholders: layout.placeholders.map((p) => {
      if (!cut.has(p.idx)) return p;
      const { x, y, w } = p.style;
      const h = low - ROOM_IN - y;
      return { ...p, style: { ...p.style, h }, shapeXml: withShapeXfrm(p.shapeXml, { x: emu(x), y: emu(y), cx: emu(w), cy: emu(h) }) };
    }),
  };
}

/** The note right under the cards, from their left edge (where the title of such a template starts too), when nothing of the template stands there. */
function underPanels<L extends Pick<LayoutInfo, "placeholders" | "sourceGap" | "sourceLeft">>(layout: L, low: number, { left, bottom }: { left: number; bottom: number }): L {
  const end = bottom + GAP_IN + NOTE_ROOM_IN;
  const taken = [...layout.placeholders.map((p) => p.style), ...((layout as Partial<LayoutInfo>).decorations ?? [])]
    .some((b) => b.y >= bottom - GAP_IN && b.y < end);
  return taken || end > SLIDE_IN.h ? layout : { ...layout, sourceGap: bottom - low + GAP_IN, sourceLeft: left };
}
