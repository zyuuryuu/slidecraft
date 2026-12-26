/**
 * useCollabTabs.ts — #774 (裁定 A): the tab side of collaboration, kept out of App.tsx.
 *
 * - `locked`: the ACTIVE tab's edit lock (collab-lock.ts docLocked) — App syncs it into editLockedRef and uses it
 *   for every disable / gate, so a local tab (opened file, new deck from the draft) is editable while collaborating.
 * - Re-points the projection (the host deck → GUI mirror) whenever the active tab CHANGES (switch, open, new tab,
 *   close) or its document starts / ends being shared (#1012): a local tab pauses it (never clobbered by a host deck), a host tab mirrors its doc. The first render is
 *   left alone so the projection's initial adopt (an empty GUI taking the AI's first doc) still works.
 * - `onHostDeckApplied`: when that adopt lands a host doc in a tab that mirrors none, link the tab to it — otherwise
 *   it would show the host doc yet be unlocked (a local write to the host doc, against ADR-0033).
 * - Still-blocked actions on the host doc tell why instead of doing nothing: closing its tab, accepting a proposal.
 */
import { useCallback, useEffect, useRef } from "react";
import i18n from "../i18n";
import { docLocked } from "./collab-tab-lock";
import { FOCUS_REPORT_DEBOUNCE_MS, focusIndices } from "./collab-focus";
import type { DocState } from "./useDocumentStore";

export interface CollabTabsArgs {
  collaborating: boolean;
  seedPending: boolean;
  /** #1012: the tab being handed to the AI right now (useCollabSharing). */
  sharingId?: string;
  docs: DocState[];
  activeId: string;
  closeDoc: (id: string) => void;
  linkHostDoc: (id: string, hostDocId: string) => void;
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
  onHostDeckApplied: (hostDocId: string, isInitial: boolean) => void;
  /** The host doc the active tab mirrors (undefined = a local tab the AI cannot see) — the ✨ AI panel's lists key on it. */
  activeHostDocId: string | undefined;
}

export function useCollabTabs({ collaborating, seedPending, sharingId, docs, activeId, closeDoc, linkHostDoc, setActiveHostDoc, notify, activeSlide, selected, reportFocus }: CollabTabsArgs): CollabTabs {
  const active = docs.find((d) => d.id === activeId);
  const state = { collaborating, seedPending, sharingId };
  const locked = docLocked(state, active, true);
  const activeHostDocId = active?.hostDocId;

  const prevActiveRef = useRef({ activeId, activeHostDocId });
  useEffect(() => {
    const prev = prevActiveRef.current;
    if (prev.activeId === activeId && prev.activeHostDocId === activeHostDocId) return;
    prevActiveRef.current = { activeId, activeHostDocId };
    setActiveHostDoc(activeHostDocId ?? null);
  }, [activeId, activeHostDocId, setActiveHostDoc]);

  // #847 (ADR-0042 D3): report what the human is looking at (host doc + slides; a local tab = docId null) once the
  // selection settles, so a burst of clicks / arrow keys sends one report.
  useEffect(() => {
    const id = setTimeout(() => reportFocus(activeHostDocId ?? null, focusIndices(activeSlide, selected)), FOCUS_REPORT_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [activeHostDocId, activeSlide, selected, reportFocus]);

  const handleCloseDoc = useCallback((id: string) => {
    const d = docs.find((x) => x.id === id);
    if (docLocked({ collaborating, seedPending, sharingId }, d, id === activeId)) notify(i18n.t("collab.hostTabCloseBlocked"));
    else closeDoc(id);
  }, [docs, activeId, collaborating, seedPending, sharingId, closeDoc, notify]);

  const guardAccept = useCallback(
    (accept: () => void) => (locked ? () => notify(i18n.t("collab.acceptBlocked")) : accept),
    [locked, notify],
  );

  const onHostDeckApplied = useCallback((hostDocId: string, isInitial: boolean) => {
    if (isInitial && activeHostDocId === undefined) linkHostDoc(activeId, hostDocId);
  }, [activeId, activeHostDocId, linkHostDoc]);

  return { locked, handleCloseDoc, guardAccept, onHostDeckApplied, activeHostDocId };
}
