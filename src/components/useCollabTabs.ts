/**
 * useCollabTabs.ts — #774 (裁定 A): the tab side of collaboration, kept out of App.tsx.
 *
 * - `locked`: is the ACTIVE tab's document shared with an AI (collab-tab-lock.ts)? App syncs it into editLockedRef and uses
 *   it for every disable / gate; every other tab stays editable.
 * - Points the projection (the host deck → GUI mirror) at the active tab's host doc whenever the tab changes, or its
 *   document starts / ends being shared; a local tab pauses it.
 * - Still-blocked actions on a shared doc tell why instead of doing nothing: closing its tab, accepting a proposal.
 */
import { useCallback, useEffect } from "react";
import i18n from "../i18n";
import { docLocked } from "./collab-tab-lock";
import { FOCUS_REPORT_DEBOUNCE_MS, focusIndices } from "./collab-focus";
import type { DocState } from "./useDocumentStore";

export interface CollabTabsArgs {
  docs: DocState[];
  activeId: string;
  closeDoc: (id: string) => void;
  setActiveHostDoc: (hostDocId: string | null) => void;
  notify: (message: string) => void;
  /** #847: the focused slide + the selection, reported to the host for the AI's get_user_focus. */
  activeSlide: number;
  selected: ReadonlySet<number>;
  reportFocus: (hostDocId: string | null, indices: number[]) => void;
}

export interface CollabTabs {
  locked: boolean;
  handleCloseDoc: (id: string) => void;
  guardAccept: (accept: () => void) => () => void;
  /** The host doc the active tab shows (undefined = a local tab the AI cannot see) — the ✨ AI panel's lists key on it. */
  activeHostDocId: string | undefined;
}

export function useCollabTabs({ docs, activeId, closeDoc, setActiveHostDoc, notify, activeSlide, selected, reportFocus }: CollabTabsArgs): CollabTabs {
  const active = docs.find((d) => d.id === activeId);
  const locked = docLocked(active);
  const activeHostDocId = active?.hostDocId;

  useEffect(() => setActiveHostDoc(activeHostDocId ?? null), [activeId, activeHostDocId, setActiveHostDoc]);

  // #847 (ADR-0042 D3): report what the human is looking at (host doc + slides; a local tab = docId null) once the
  // selection settles, so a burst of clicks / arrow keys sends one report.
  useEffect(() => {
    const id = setTimeout(() => reportFocus(activeHostDocId ?? null, focusIndices(activeSlide, selected)), FOCUS_REPORT_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [activeHostDocId, activeSlide, selected, reportFocus]);

  const handleCloseDoc = useCallback((id: string) => {
    if (docLocked(docs.find((x) => x.id === id))) notify(i18n.t("collab.hostTabCloseBlocked"));
    else closeDoc(id);
  }, [docs, closeDoc, notify]);

  const guardAccept = useCallback(
    (accept: () => void) => (locked ? () => notify(i18n.t("collab.acceptBlocked")) : accept),
    [locked, notify],
  );

  return { locked, handleCloseDoc, guardAccept, activeHostDocId };
}
