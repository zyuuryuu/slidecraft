/**
 * unsent-queue.ts — #1304: the edits of shared documents until the host HAS them, by host docId. An edit leaves only once it
 * was accepted: a deck that arrives while it is on its way is still shown with the typed text on top (rebaseUnsent), and an
 * edit refused because an AI was first is sent again, from the slide's new place. Pure.
 */
import type { DeckIR, SlideIR } from "../engine/slide-schema";
import { rebaseUnsent, type UnsentEdit, type UnsentEdits } from "./unsent-edits";

export interface Sent { ok: boolean; stale?: boolean; message?: string }
/** Sends one slide. A `stale` answer comes after the newer deck was merged here, if the document is still followed. */
export type SendSlide = (index: number, slide: SlideIR, slideCount: number) => Promise<Sent>;

/** An edit refused this many times in a row waits for the document's next change: never an endless loop. */
export const MAX_TRIES = 5;

interface Doc { edits: UnsentEdits; count: number; sending: number }

export class UnsentQueue {
  private readonly docs = new Map<string, Doc>();

  /** The human changed a slide. `before` = the slide without the change, `slideCount` = the deck's. */
  put(docId: string, index: number, slide: SlideIR, before: SlideIR | undefined, slideCount: number): void {
    const doc = this.docs.get(docId) ?? { edits: new Map(), count: 0, sending: 0 };
    const old = doc.edits.get(index);
    doc.edits.set(index, { slide, from: old ? old.from : before, id: old?.id ?? {} });
    doc.count = slideCount;
    this.docs.set(docId, doc);
  }

  /** The host's deck with the unsent edits on top, and how many had no slide left. */
  merge(docId: string, next: DeckIR): { deck: DeckIR; lost: number } {
    const doc = this.docs.get(docId);
    if (!doc) return { deck: next, lost: 0 };
    const r = rebaseUnsent(next, doc.edits, next.slides.length === doc.count);
    doc.edits = r.unsent;
    doc.count = next.slides.length;
    return { deck: r.deck, lost: r.lost };
  }

  /** The document is not shared any more: nothing is sent. */
  forget(docId: string): void {
    this.docs.delete(docId);
  }

  /** Something waits that no `send` is taking care of. */
  waits(docId: string): boolean {
    const doc = this.docs.get(docId);
    return !!doc && doc.edits.size > 0 && doc.sending === 0;
  }

  /** Send the edits that are here now, one after the other (each advances the host's revision). `followed` = newer decks of
   *  the document still arrive here; without them a refused edit cannot be put right, and waits. Returns the refusals that
   *  the human has to know. */
  async send(docId: string, one: SendSlide, followed: () => boolean): Promise<Sent[]> {
    const doc = this.docs.get(docId);
    const told: Sent[] = [];
    if (!doc) return told;
    doc.sending++;
    try {
      for (const { id } of [...doc.edits.values()]) await this.sendOne(doc, id, one, followed, told);
    } finally {
      doc.sending--;
    }
    return told;
  }

  private async sendOne(doc: Doc, id: UnsentEdit["id"], one: SendSlide, followed: () => boolean, told: Sent[]): Promise<void> {
    const find = () => [...doc.edits].find(([, e]) => e.id === id);
    for (let tries = 1; ; tries++) {
      const at = find();
      if (!at) return; // its slide is gone (merge told so)
      const [index, { slide }] = at;
      const r = await one(index, slide, doc.count);
      const now = find();
      if (r.ok) {
        // Typed on meanwhile → that is still unsent, on top of what the host has now.
        if (now && now[1].slide !== slide) now[1].from = slide;
        else if (now) doc.edits.delete(now[0]);
        return;
      }
      if (r.stale) {
        if (tries < MAX_TRIES && followed()) continue;
        if (followed()) told.push(r);
        return; // stays here
      }
      if (now?.[1].slide === slide) doc.edits.delete(now[0]); // refused for what it says: sending it again changes nothing
      told.push(r);
      return;
    }
  }
}
