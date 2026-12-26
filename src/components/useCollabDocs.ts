/**
 * useCollabDocs.ts — collaboration wired to the open documents: the host connection (useCollab), the tab in front
 * (useCollabTabs) and sharing (useCollabSharing). App uses this one hook; the live test (tests/collab-docs-live.test.tsx)
 * drives the same wiring against a real host.
 */
import { useMemo } from "react";
import i18n from "../i18n";
import { useCollab, type UseCollabArgs } from "./useCollab";
import { useCollabTabs } from "./useCollabTabs";
import { useCollabSharing } from "./useCollabSharing";
import { usersOf, type TabMark } from "./collab-tab-lock";
import type { useDeckController } from "./useDeckController";

type Controller = Pick<
  ReturnType<typeof useDeckController>,
  | "docs" | "activeId" | "activeSlide" | "selected" | "closeDoc" | "linkHostDoc" | "setHostDocTemplate" | "setHostDeck" | "openHostDoc" | "releaseHostDoc"
  | "flushHostEdits" | "mergeUnsentEdits"
>;

export function useCollabDocs({ controller: c, notify, ...rest }: Pick<UseCollabArgs, "masters" | "getMasterBytes" | "onFollow"> & { controller: Controller; notify: (message: string) => void }) {
  const front = c.docs.find((d) => d.id === c.activeId)?.hostDocId;
  const collab = useCollab({
    ...rest,
    applyDeck: (d, isInitial, docId) => c.setHostDeck(docId, d && docId === front ? c.mergeUnsentEdits(d) : d, isInitial ? "silent" : "commit"),
    applyHostTemplate: c.setHostDocTemplate, // #616: an AI template swap reaches the tab showing that doc
    onNewHostDoc: (docId, title, content) => c.openHostDoc(docId, title || i18n.t("controller.untitledDoc"), content),
    flushEdits: c.flushHostEdits,
    onHostDocEnded: (docId, content, unused) => {
      c.releaseHostDoc(docId, content && docId === front ? { ...content, deck: c.mergeUnsentEdits(content.deck, true) } : content);
      if (unused && docId === front) notify(i18n.t("collab.sharingEndedUnused"));
    },
  });
  const tabs = useCollabTabs({
    docs: c.docs, activeId: c.activeId, closeDoc: c.closeDoc, activeSlide: c.activeSlide, selected: c.selected, notify,
    setActiveHostDoc: collab.setActiveHostDoc, reportFocus: collab.reportFocus,
  });
  const sharing = useCollabSharing({ collab, docs: c.docs, activeId: c.activeId, linkHostDoc: c.linkHostDoc, notify });

  // P2.5: per-slide edits and Undo/Redo of a shared document go to the host (single truth), bound to the document they were
  // made in; stale/empty results surface a never-silent toast.
  const { sendSlideMarkdown, serverUndo, serverRedo } = collab;
  const bridge = useMemo(
    () => (front ? { sendSlideMarkdown: (index: number, md: string) => sendSlideMarkdown(index, md, front), serverUndo, serverRedo, notify } : null),
    [front, sendSlideMarkdown, serverUndo, serverRedo, notify],
  );
  // #1011: which AI may use the document of a tab, and whether it changed since the tab was last in front.
  const { approvals, unseen } = collab;
  const marks = useMemo(
    () => new Map((approvals?.sharing?.documents ?? []).map((d): [string, TabMark] => [d.docId, { users: usersOf(d.permissions), unseen: unseen.includes(d.docId) }])),
    [approvals, unseen],
  );
  return { collab, tabs, sharing, bridge, marks };
}
