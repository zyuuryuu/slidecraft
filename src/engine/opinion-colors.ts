/**
 * opinion-colors.ts — the parts of a whole that say an opinion (`満足 / どちらでもない / 不満`): which side each name is on,
 * and its colour. Good is green, bad red and between them a pale gray, the two of a change (judgedColors), so that the bad
 * part is never the one that is least seen. Where the author names the colour of any part, the caller leaves all of them to
 * the author: green or red beside a chosen colour is a mix nobody asked for. For split bars in tables and for charts (ADR-0052 D8). Pure (R2).
 */
import { judgedColors } from "./table-scale";
import { contrast, mix } from "./table-colors";

const GOOD = ["満足", "賛成", "同意", "良い", "よい", "はい", "肯定", "肯定的", "そう思う", "satisfied", "agree", "good", "yes", "positive"];
const BAD = [
  "不満", "不満足", "反対", "不同意", "悪い", "良くない", "よくない", "いいえ", "否定", "否定的", "そう思わない",
  "dissatisfied", "unsatisfied", "disagree", "bad", "poor", "no", "negative",
];
const DEGREE_RE = /^(?:とても|大変|たいへん|非常に|かなり|強く|やや|少し|まあ|おおむね|概ね|どちらかといえば|どちらかというと|very|strongly|somewhat|rather)\s*/i;
const WEAKEST = 0.55; // a mild opinion beside a strong one keeps this much of the colour
const WEAKEST_ON_DARK = 0.4; // the two are both dark there: this puts the mild one halfway between the strong one and the gray
const MIDDLE = 1.35; // contrast of the part between them with the page, on a dark one:
const MIDDLE_ON_DARK = 1.6;

/** 1 = good, -1 = bad, 0 = neither. */
export function opinionOf(name: string): 1 | 0 | -1 {
  const word = name.trim().replace(DEGREE_RE, "").toLowerCase();
  return GOOD.includes(word) ? 1 : BAD.includes(word) ? -1 : 0;
}

/** Whether the names have both a good and a bad side. */
export const hasSides = (names: readonly string[]): boolean => names.some((n) => opinionOf(n) > 0) && names.some((n) => opinionOf(n) < 0);

/** The colours (hex without #) of parts with these names on `page`, in their order; undefined unless they have both a good
 *  and a bad side. Of several on one side, the one furthest from the other side is the strongest. */
export function opinionColors(names: readonly string[], page: string): string[] | undefined {
  const sides = names.map(opinionOf);
  const of = (side: number) => sides.flatMap((s, i) => (s === side ? [i] : []));
  const [goods, bads] = [of(1), of(-1)];
  if (!hasSides(names)) return undefined;
  const { good, bad } = judgedColors(page);
  const dark = contrast(page, "FFFFFF") > contrast(page, "000000");
  const grays = Array.from({ length: 50 }, (_, i) => mix(page, dark ? "FFFFFF" : "000000", i / 50));
  const middle = grays.find((g) => contrast(g, page) >= (dark ? MIDDLE_ON_DARK : MIDDLE))!;
  const goodFirst = goods[0] < bads[0];
  return sides.map((side, i) => {
    if (side === 0) return middle;
    const own = side > 0 ? goods : bads;
    const rank = (side > 0) === goodFirst ? own.indexOf(i) : own.length - 1 - own.indexOf(i);
    return mix(middle, side > 0 ? good : bad, own.length === 1 ? 1 : 1 - (rank / (own.length - 1)) * (1 - (dark ? WEAKEST_ON_DARK : WEAKEST)));
  });
}
