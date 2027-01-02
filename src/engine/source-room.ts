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
import { layoutBlockBox } from "./layout-block-paint";
import { NOTE_H, noteSize, sourceNoteText } from "./source-note";

/** What the content area gives up, and how much of it stands between its last line and the note (6pt of air in all). */
const ROOM_IN = 0.18;
const GAP_IN = 0.06;
const EMU_PER_IN = 914400;
const emu = (inches: number) => Math.round(inches * EMU_PER_IN);

type NoteKey = "sourceGap" | "sourceLeft" | "sourceRight";

export function withSourceRoom<L extends Pick<LayoutInfo, "placeholders" | NoteKey>>(slide: SlideIR, layout: L): L {
  const row = slide.placeholders.find((c) => c.idx === "source");
  if (!row?.paragraphs.some((p) => p.segments.some((s) => s.text.trim())) || layout.placeholders.some((p) => fieldSlotOf(p) === "source")) return layout;
  const bodies = bodyPlaceholders(layout.placeholders);
  if (bodies.length === 0) return layout;
  const low = Math.max(...bodies.map((p) => p.style.y + p.style.h));
  // #1326: a long source takes more lines, and the content gives up the height of each one after the first.
  const right = Math.max(...bodies.map((p) => p.style.x + p.style.w));
  const noteH = (left: number, end = right) => noteSize(sourceNoteText(slide, row), end - left).h;
  // A text inside a card of the template: the note stands under the card, and the text keeps its box.
  const panels = ((layout as Partial<LayoutInfo>).decorations ?? []).filter((d) => bodies.some((p) => d.w < p.style.w * 1.5 && d.x <= p.style.x && d.x + d.w > p.style.x + p.style.w / 2 && d.y <= p.style.y && d.y + d.h >= p.style.y + p.style.h));
  if (panels.length > 0) return underPanels(layout, low, noteH, { left: Math.min(...panels.map((d) => d.x)), bottom: Math.max(...panels.map((d) => d.y + d.h)) });
  const room = ROOM_IN + noteH(Math.min(...bodies.map((p) => layoutBlockBox(p).x))) - NOTE_H;
  const cut = new Set(bodies.filter((p) => p.style.y + p.style.h > low - room && p.style.h > 1).map((p) => p.idx));
  if (cut.size === 0) return layout;
  return {
    ...layout,
    sourceGap: GAP_IN,
    placeholders: layout.placeholders.map((p) => {
      if (!cut.has(p.idx)) return p;
      const { x, y, w } = p.style;
      const h = low - room - y;
      return { ...p, style: { ...p.style, h }, shapeXml: withShapeXfrm(p.shapeXml, { x: emu(x), y: emu(y), cx: emu(w), cy: emu(h) }) };
    }),
  };
}

/** The note right under the cards, from their left edge (where the title of such a template starts too), when nothing of
 *  the template stands there. Beside the page number a long note keeps to the left of it. */
function underPanels<L extends Pick<LayoutInfo, "placeholders" | NoteKey>>(layout: L, low: number, noteH: (left: number, right?: number) => number, { left, bottom }: { left: number; bottom: number }): L {
  const things = [...layout.placeholders.map((p) => p.style), ...((layout as Partial<LayoutInfo>).decorations ?? [])].filter((b) => b.y >= bottom - GAP_IN);
  const endAt = (right?: number) => bottom + GAP_IN + noteH(left, right);
  const meets = (end: number) => things.filter((b) => b.y < end);
  const under = { ...layout, sourceGap: bottom - low + GAP_IN, sourceLeft: left };
  const met = meets(endAt());
  if (met.length === 0) return endAt() > SLIDE_IN.h ? layout : under;
  const sourceRight = Math.min(...met.map((b) => b.x)) - GAP_IN;
  if (sourceRight <= SLIDE_IN.w / 2) return layout; // something across the page, not a page number
  const end = endAt(sourceRight);
  const clear = end <= SLIDE_IN.h && meets(end).every((b) => b.x >= sourceRight);
  return clear ? { ...under, sourceRight } : layout;
}
