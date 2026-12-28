/**
 * deck-notices.ts — a fact about the TEMPLATE is told once per deck, not once per slide.
 *
 * "This template has no subtitle box, so the subtitle is drawn as a line" is true of every slide that has a subtitle and
 * asks for nothing: on company templates such lines were a third of all review output (3,900 of 11,000 on the samples,
 * 2026-12-28) and hid the few that matter. The first slide keeps the message, with the other slides' numbers. Pure (R2).
 */
import type { DeckIssue } from "./deck-diagnostics";
import type { ReviewRuleId } from "./review-rules";

/** An ATX heading mark at the start of a drawn text. `#1` / `#タグ` (no space) is ordinary text. */
export const MARKDOWN_HEADING_RE = /^#{1,6}\s+\S/;

/** What makes two of them the same fact. */
const FACT: Partial<Record<ReviewRuleId, (i: DeckIssue) => string>> = {
  "field-row-rescued": (i) => i.message.split(":")[0], // the row's name; where it goes differs by layout
  "section-footer-injected": () => "",
  "missing-column-layout": (i) => i.message,
  "source-missing": () => "",
  "marker-layout-missing": (i) => i.message,
  "unknown-layout-pin": (i) => i.message.split("」")[0],
};
const MAX_NUMBERS = 6;

export function oncePerDeck(issues: readonly DeckIssue[]): DeckIssue[] {
  const others = new Map<DeckIssue, Set<number>>();
  const firsts = new Map<string, DeckIssue>();
  const out = issues.filter((i) => {
    const fact = i.id && FACT[i.id];
    if (!fact) return true;
    const key = `${i.id} ${fact(i)}`;
    const first = firsts.get(key);
    if (!first) { firsts.set(key, i); others.set(i, new Set()); return true; }
    if (first.slideIndex !== i.slideIndex) others.get(first)!.add(i.slideIndex + 1);
    return false;
  });
  return out.map((i) => {
    const also = [...(others.get(i) ?? [])];
    return also.length === 0 ? i : { ...i, message: `${i.message}。ほかに ${also.length} 枚（${also.slice(0, MAX_NUMBERS).join("・")}${also.length > MAX_NUMBERS ? " …" : ""}）` };
  });
}
