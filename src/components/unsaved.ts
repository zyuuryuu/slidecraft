/**
 * unsaved.ts — is there work in this tab that closing it would lose? (#1033)
 *
 * Judged from the CONTENT, not from an "edited" flag: the deck + template as last saved or opened (DocState.saved)
 * against the deck + template now. So undoing back to the saved state counts as saved again, and the many paths that
 * write the deck (forms, AI, the collab mirror, the draft) need no flag of their own.
 */
import { sameDeckContent } from "../engine/slide-remap";
import type { DocState } from "./useDocumentStore";
import type { DocSummary } from "../ipc/collab-projection";

export function isUnsaved(doc: DocState): boolean {
  const deck = doc.history.present;
  // No slides: nothing to lose, unless a draft that does not parse is being written (its text lives only here).
  if (!deck?.slides.length) return doc.parseError !== null && doc.mdText.trim() !== "";
  if (!doc.saved?.deck || doc.saved.templateData !== doc.templateData) return true;
  return !sameDeckContent(doc.saved.deck, deck);
}

/** Did the AI app save this shared doc? The host clears `dirty` on the AI's save_project / open_project. A doc the HUMAN
 *  shared (`ourDocId`) also starts clean (we opened it there ourselves), so until it changes the host's word says nothing. */
export function savedByHost(doc: Pick<DocSummary, "docId" | "dirty" | "rev"> | undefined, ourDocId: string | undefined): boolean {
  return !!doc && !doc.dirty && (doc.docId !== ourDocId || doc.rev > 0);
}
