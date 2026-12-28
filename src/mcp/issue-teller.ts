/**
 * issue-teller.ts — ADR-0054: which review issues an AI connection is told, when, and how often. Every sentence a tool
 * returns stays in the conversation and is paid for again on each later turn, so a sentence is sent ONCE:
 *
 *  - an edit answers with the "must fix" issues (level warn) it brought anywhere, and those of the slides it touched that
 *    this connection has not read yet, as { slideIndex, id, message };
 *  - one it has read and that is still on a touched slide comes back as its id only (`still`): enough to know that the
 *    edit did not fix it, or to leave it on purpose;
 *  - the rest is a number (`otherIssues`); "worth a look" (info) waits for the full check;
 *  - the full check (get_deck_issues) and the answer that opens a deck give everything, the same sentence once with the
 *    slides it is about.
 *
 * GUI connections are programs and never come here (server.ts asks `isLean`).
 */
import type { DeckIssue } from "../engine/deck-diagnostics";
import type { Session } from "./session";

/** One sentence and the slides it is about. */
export interface ToldIssue { slideIndex: number; alsoOn?: number[]; id?: DeckIssue["id"]; level?: DeckIssue["level"]; message: string }
export interface EditIssues { diagnostics: ToldIssue[]; still?: { slideIndex: number; id?: DeckIssue["id"] }[]; otherIssues?: number }

const sentenceOf = (i: DeckIssue): string => JSON.stringify([i.id, i.message]);

/** The issues that were not there before the edit; a second one with the same sentence is new. Neither the position nor
 *  the slide's title counts: a slide that moved, or whose title was reworded, brings no new issue. */
function broughtBy(now: readonly DeckIssue[], before: readonly DeckIssue[]): Set<DeckIssue> {
  const known = new Map<string, number>();
  for (const i of before) known.set(sentenceOf(i), (known.get(sentenceOf(i)) ?? 0) + 1);
  return new Set(now.filter((i) => {
    const left = known.get(sentenceOf(i)) ?? 0;
    if (left > 0) known.set(sentenceOf(i), left - 1);
    return left === 0;
  }));
}

/** The same sentence once, in the order given. */
export function onceEach(issues: readonly DeckIssue[], withLevel: boolean): ToldIssue[] {
  const out = new Map<string, ToldIssue>();
  for (const i of issues) {
    const same = out.get(sentenceOf(i));
    if (!same) out.set(sentenceOf(i), { slideIndex: i.slideIndex, id: i.id, ...(withLevel ? { level: i.level } : {}), message: i.message });
    else if (same.slideIndex !== i.slideIndex && !same.alsoOn?.includes(i.slideIndex)) (same.alsoOn ??= []).push(i.slideIndex);
  }
  return [...out.values()];
}

/** What an edit's answer says. `touched` undefined = the edit reached the whole deck. `told` holds the sentences this
 *  connection has read; the ones returned are added to it. */
export function editIssues(now: readonly DeckIssue[], before: readonly DeckIssue[], touched: readonly number[] | undefined, told: Set<string>): EditIssues & { shown: DeckIssue[] } {
  const brought = broughtBy(now, before);
  const warns = now.filter((i) => i.level === "warn");
  const here = (i: DeckIssue): boolean => !touched || touched.includes(i.slideIndex);
  const shown = warns.filter((i) => brought.has(i) || (here(i) && !told.has(sentenceOf(i))));
  const left = warns.filter((i) => !shown.includes(i));
  const still = touched ? left.filter(here).map(({ slideIndex, id }) => ({ slideIndex, id })) : [];
  const others = left.length - still.length;
  for (const i of shown) told.add(sentenceOf(i));
  return { diagnostics: onceEach(shown, false), ...(still.length ? { still } : {}), ...(others ? { otherIssues: others } : {}), shown };
}

interface Seen { deck: unknown; template: unknown; notices: unknown; rules: string; issues: readonly DeckIssue[] }

/** One per connection: what it has read of each document, and the issues the document had after its last edit. */
export function issueTeller(diagnose: (s: Session) => readonly DeckIssue[]) {
  const seen = new WeakMap<Session, Seen>();
  const read = new WeakMap<Session, Set<string>>();
  const rulesOf = (s: Session): string => [...s.disabledReviewRules].sort().join();
  const toldTo = (s: Session): Set<string> => {
    const have = read.get(s) ?? new Set<string>();
    read.set(s, have);
    return have;
  };
  return {
    /** The issues before an edit, without diagnosing the deck twice per edit: the answer to one edit IS the "before" of
     *  the next. A deck, template and notice list are replaced, never changed in place, so the same references (and the
     *  same rules switched off) mean the same issues; anything else is diagnosed afresh. */
    before(s: Session): readonly DeckIssue[] {
      const m = seen.get(s);
      const same = m && m.deck === s.deck && m.template === s.template && m.notices === s.parseNotices && m.rules === rulesOf(s);
      return same ? m.issues : diagnose(s);
    },
    after(s: Session, issues: readonly DeckIssue[]): void {
      seen.set(s, { deck: s.deck, template: s.template, notices: s.parseNotices, rules: rulesOf(s), issues });
    },
    edit: (s: Session, now: readonly DeckIssue[], before: readonly DeckIssue[], touched: readonly number[] | undefined) => editIssues(now, before, touched, toldTo(s)),
    /** Everything, must-fix first: the connection asked for it, or has just opened the deck. */
    all(s: Session, issues: readonly DeckIssue[]): ToldIssue[] {
      for (const i of issues) toldTo(s).add(sentenceOf(i));
      return onceEach([...issues.filter((i) => i.level === "warn"), ...issues.filter((i) => i.level !== "warn")], true);
    },
  };
}
