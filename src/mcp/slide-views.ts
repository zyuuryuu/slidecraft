/**
 * slide-views.ts — #1019 (ADR-0047 D4): several conversations may edit one document; none may write over a change it does
 * not know, and none may undo another's. State only, PURE Node; the rules live here ONCE and server.ts asks them.
 *
 *  - A VIEW, per permission: the slides as that conversation knows them, by position. It starts as the deck it was handed,
 *    moves on with its own changes and with every text read, and does not move when someone else changes the deck. An edit
 *    aimed at a position where the view and the deck differ is refused with `slide-changed`, together with what is there now.
 *  - AUTHORSHIP, per deck state: which permission made it (nothing = the human). An AI undoes only the change it made, and
 *    redoes only what it undid itself.
 *
 * The GUI and solo have no permission: nothing here ever refuses them (the GUI sends expectedRev).
 */
import type { DeckIR, SlideIR } from "../engine/slide-schema";
import { slideTitle } from "../engine/md-serializer";
import { sameSlide } from "../engine/slide-sharing";
import type { DocEntry } from "./host-core";
import { permissionOf, realEntryOf } from "./entry-mask";
import { slideToMarkdown } from "./session";

type View = readonly (SlideIR | undefined)[]; // undefined = this conversation does not know what is there
/** What a tool reads or aims at: one slide, or the whole deck. */
export type Slides = number | "all";

const views = new WeakMap<DocEntry, Map<string, View>>(); // the host's entry → permission id → view
const madeBy = new WeakMap<DeckIR, string>(); // a deck state → the permission whose change made it
const undoneBy = new WeakMap<DeckIR, string>(); // a deck state → the permission that undid it

const slidesOf = (d: DeckIR | null | undefined): readonly SlideIR[] => d?.slides ?? [];
const knows = (known: SlideIR | undefined, now: SlideIR | undefined): boolean => known === now || (!!known && !!now && sameSlide(known, now));

function setView(entry: DocEntry, id: string, view: View): void {
  const real = realEntryOf(entry);
  const all = views.get(real) ?? new Map<string, View>();
  all.set(id, view);
  views.set(real, all);
}
const viewOf = (entry: DocEntry, id: string): View => views.get(realEntryOf(entry))?.get(id) ?? [];

/** The conversation was given the text of these slides (a read, or the document itself). */
export function noteShown(entry: DocEntry, shown: Slides): void {
  const id = permissionOf(entry)?.id;
  if (!id) return;
  const now = slidesOf(entry.session.deck);
  if (shown === "all") return setView(entry, id, now);
  if (!now[shown]) return;
  const view = [...viewOf(entry, id)];
  view[shown] = now[shown];
  setView(entry, id, view);
}

export interface SlideChanged {
  ok: false;
  code: "slide-changed";
  error: string;
  slides: { index: number; title: string }[];
  changed: { index: number; markdown: string }[];
}

/** Refuse an edit aimed at something the conversation has not seen; undefined = go ahead. The answer shows it, so the
 *  same edit can be decided again with one more call. */
export function refuseUnseen(entry: DocEntry, target: Slides | undefined): SlideChanged | undefined {
  const id = permissionOf(entry)?.id;
  const deck = entry.session.deck;
  if (!id || !deck || target === undefined) return undefined;
  const view = viewOf(entry, id);
  const now = deck.slides;
  const size = Math.max(view.length, now.length);
  if (target === "all" ? Array.from({ length: size }, (_, i) => i).every((i) => knows(view[i], now[i])) : target < 0 || target >= size || knows(view[target], now[target])) return undefined;
  // The new positions of the slides it knows; the target (or, for the whole deck, every unknown slide) is shown now.
  const next = now.map((s) => (view.some((v) => knows(v, s)) ? s : undefined));
  const show = next.flatMap((s, i) => (!s && (target === "all" || i === target) ? [i] : []));
  if (target !== "all" && now[target] && !show.includes(target)) show.push(target); // known, but it moved here
  for (const i of show) next[i] = now[i];
  setView(entry, id, next);
  const { catalog, template } = entry.session;
  return {
    ok: false,
    code: "slide-changed",
    error: "あなたが最後に読んだ後に、利用者か別の会話がこの資料を変えたので、書き込みませんでした。今の一覧（slides）と、変わったスライドの中身（changed）を確かめ、必要なら今の番号でもう一度行ってください。",
    slides: now.map((s, index) => ({ index, title: slideTitle(s) ?? "" })),
    changed: show.map((index) => ({ index, markdown: slideToMarkdown(deck, index, catalog, template?.layouts) })),
  };
}

/** A change was committed through this entry (host.ts onMutated): remember whose it is, and move its maker's view along. */
export function noteCommitted(entry: DocEntry, tool: string): void {
  const id = permissionOf(entry)?.id;
  const { past, present, future } = entry.history;
  const before = tool === "undo" ? future[0] : past.at(-1);
  if (tool === "undo") mark(undoneBy, before, id);
  else if (tool !== "redo") mark(madeBy, present, id);
  if (!id) return;
  const old = slidesOf(before);
  const now = slidesOf(present);
  const view = viewOf(entry, id);
  const kept = new Set(now);
  const knewAll = old.every((s, i) => kept.has(s) || knows(view[i], s)); // new slides made only from what it knew
  setView(entry, id, now.map((s) => { const i = old.indexOf(s); return i >= 0 ? view[i] : knewAll ? s : undefined; }));
}
function mark(map: WeakMap<DeckIR, string>, deck: DeckIR | null | undefined, id: string | undefined): void {
  if (!deck) return;
  if (id) map.set(deck, id);
  else map.delete(deck);
}

/** May this connection step the history? An AI: only over its own change. undefined = yes. */
export function refuseStep(entry: DocEntry, step: "undo" | "redo"): { ok: false; code: "undo-not-yours"; error: string } | undefined {
  const id = permissionOf(entry)?.id;
  const { past, present, future } = entry.history;
  const deck = step === "undo" ? (past.length > 0 ? present : null) : future[0];
  if (!id || !deck) return undefined; // nothing to step over: the usual answer says so
  if (madeBy.get(deck) === id && (step === "undo" || undoneBy.get(deck) === id)) return undefined;
  return { ok: false, code: "undo-not-yours", error: "直前の変更は、利用者か別の会話が行ったものなので、取り消し・やり直しをしませんでした。自分の変更を直すには set_slide_markdown で書き直してください。利用者は画面の「AI の変更」から 1 件ずつ戻せます。" };
}
