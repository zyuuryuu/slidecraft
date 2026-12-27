/** collab-projection-types.ts — what collab-projection.ts hands to the GUI (types only; split out for the 400-line rule). */
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";

export interface DocSummary {
  docId: string;
  title: string;
  slideCount: number;
  dirty: boolean;
  rev: number;
  /** #616 (ADDITIVE): the rev at which the doc's template was last replaced (0 = as minted). */
  templateRev?: number;
  shared: boolean;
  /** #1011: the doc moved on since the GUI last showed it (set by the projection, not by the host). */
  unseen?: boolean;
}

/** #616: the doc's replaced template, pulled from the host (save_project) → App sets it on that doc's tab. */
export interface ProjectedTemplate {
  docId: string;
  rev: number;
  template: TemplateData;
  templateName: string;
}

export interface ProjectedDeck {
  deck: DeckIR | null;
  rev: number;
  docId: string;
  title: string;
  /** True on the FIRST apply of a doc (adopt). The caller applies it 'silent' (replace the view
   *  without an undo step) so seeding the user's own deck doesn't clobber/pollute undo; subsequent
   *  revs are 'commit' (one undoable step per AI edit). */
  isInitial: boolean;
}

export interface FollowTarget {
  docId: string;
  rev: number;
  indices: number[];
}

/** Result of a P2.5 human edit round-trip. `stale` = the doc moved on under us (someone edited first);
 *  the projection has already re-pulled the host truth. */
export interface SendResult {
  ok: boolean;
  rev?: number;
  stale?: boolean;
  message?: string;
}

/** Result of a rerouted GUI Undo/Redo (host server-side history). */
export interface UndoResult {
  ok: boolean;
  rev?: number;
  canUndo?: boolean;
  canRedo?: boolean;
  reason?: string;
}
