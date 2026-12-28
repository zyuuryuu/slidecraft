/**
 * header-label.ts — #1106: the one-line label many company templates put above the content (部署名, a section name, a strap line).
 *
 * It is typed as a body, so a "title + content" layout looked like a TWO-body layout, and a one-body slide went to whatever
 * layout had exactly one body, however small (a closing page with a 0.9in box). Such a label is not a region of its own:
 * isContentBody leaves it out. Everything is judged against the same layout, never by a fixed size, and only when there is
 * no doubt, because a pair of one-line boxes is the headings of a comparison. Pure (R2).
 */
import type { PlaceholderInfo } from "./template-loader";
import { fieldSlotOf } from "./field-rows";

const LINE = 1.2;
const DEFAULT_PT = 18;
const areaOf = (p: PlaceholderInfo) => p.style.w * p.style.h;
/** A second line of its own text does not fit. */
const oneLine = (p: PlaceholderInfo) => p.style.h > 0 && p.style.h < ((p.style.fontSize || DEFAULT_PT) / 72) * LINE * 2;
/** How much larger than the label the largest body must be. */
const MUCH_LARGER = 4;

/** The label among a layout's bodies, or undefined. `bodies` = the layout's content bodies. */
export function headerLabelOf(bodies: readonly PlaceholderInfo[]): PlaceholderInfo | undefined {
  const thin = bodies.filter(oneLine);
  if (thin.length !== 1 || bodies.length < 2) return undefined;
  if (/^[A-Za-z0-9]+\.[A-Za-z0-9]+$/.test(thin[0].name)) return undefined; // SlideCraft's own naming says what each box is
  const label = thin[0];
  if (fieldSlotOf(label)) return undefined; // a Kicker / Takeaway / Source box already has its own rule
  const rest = bodies.filter((p) => p !== label);
  // The first box by idx is where the slide's text goes: a lead line, not a label.
  if (!rest.some((p) => Number(p.idx) < Number(label.idx))) return undefined;
  const bottom = label.style.y + label.style.h;
  return rest.every((p) => p.style.y >= bottom - 0.05) && Math.max(...rest.map(areaOf)) >= areaOf(label) * MUCH_LARGER ? label : undefined;
}
