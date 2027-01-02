/**
 * kicker-place.ts — what a layout without a `Kicker:` box needs so that the line can be drawn above its title (#1335):
 * the look of the template's own Kicker box, when one of its other layouts has one (the same template then shows the line
 * the same way on every page), and the master under the layout, whose logo or band must not be covered. Stamped once, at
 * load; kicker-line.ts reads it. Pure (R2).
 */
import type { LayoutInfo, MasterData } from "./template-loader";
import { fieldSlotOf } from "./field-rows";
import { masterFor } from "./slide-masters";

export interface KickerPlace {
  look?: { fontPt: number; color: string; bold: boolean };
  page: MasterData;
}

export function stampKickerPlaces(layouts: readonly LayoutInfo[], primary: MasterData): void {
  const slotIn = (l: LayoutInfo) => l.placeholders.find((p) => fieldSlotOf(p) === "kicker")?.style;
  for (const l of layouts) {
    if (slotIn(l)) continue;
    const slot = layouts.filter((o) => o.master === l.master).map(slotIn).find((s) => s && s.fontSize > 0);
    l.kickerPlace = { page: masterFor(primary, l), ...(slot ? { look: { fontPt: slot.fontSize, color: slot.fontColor, bold: slot.bold } } : {}) };
  }
}
