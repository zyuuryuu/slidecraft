/**
 * useCollabSharing.ts — #1012 (ADR-0047 D4): the 「この資料を AI と共有する」 / 「この資料の共有を終える」 buttons, for the
 * tab in front. Only that document is affected: the AI's other documents and the other AIs go on (停止 ends all).
 * While the document is being handed over its tab stays locked (`sharingId`) — an edit made meanwhile would be lost.
 * Every outcome is told (never silent).
 */
import { useCallback, useState } from "react";
import i18n from "../i18n";
import type { useCollab } from "./useCollab";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";

export interface CollabSharingArgs {
  collab: Pick<ReturnType<typeof useCollab>, "shareDoc" | "endSharingDoc">;
  collaborating: boolean;
  /** The tab in front. */
  activeId: string;
  hostDocId: string | undefined;
  deck: DeckIR | null;
  templateData: TemplateData | null;
  templateName: string;
  linkHostDoc: (id: string, hostDocId: string) => void;
  /** Send the human's buffered edits first — the final content comes from the host. */
  flushHostEdits: () => Promise<void>;
  notify: (message: string) => void;
}

export interface CollabSharing {
  /** The tab being handed over (locked meanwhile). */
  sharingId: string | undefined;
  /** Present when the tab in front can be shared: an AI is working, and this deck is not shared yet. */
  share: (() => Promise<void>) | undefined;
  /** Present when the tab in front is shared. */
  end: (() => Promise<void>) | undefined;
}

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function useCollabSharing(a: CollabSharingArgs): CollabSharing {
  const { collab, collaborating, activeId, hostDocId, deck, templateData, templateName, linkHostDoc, flushHostEdits, notify } = a;
  const { shareDoc, endSharingDoc } = collab;
  const [sharingId, setSharingId] = useState<string | undefined>(undefined);
  const [ending, setEnding] = useState(false);

  const share = useCallback(async () => {
    if (!deck || !templateData) return;
    setSharingId(activeId);
    try {
      linkHostDoc(activeId, await shareDoc({ deck, template: templateData, templateName }));
      notify(i18n.t("collab.shared"));
    } catch (e) {
      notify(i18n.t("collab.shareFailed", { reason: reasonOf(e) }));
    } finally {
      setSharingId(undefined);
    }
  }, [activeId, deck, templateData, templateName, linkHostDoc, shareDoc, notify]);

  const end = useCallback(async () => {
    if (!hostDocId) return;
    setEnding(true);
    try {
      await flushHostEdits();
      await endSharingDoc(hostDocId);
      notify(i18n.t("collab.sharingEnded"));
    } catch (e) {
      notify(i18n.t("collab.endSharingFailed", { reason: reasonOf(e) }));
    } finally {
      setEnding(false);
    }
  }, [hostDocId, flushHostEdits, endSharingDoc, notify]);

  const canShare = collaborating && !hostDocId && !sharingId && !!deck?.slides.length && !!templateData;
  return { sharingId, share: canShare ? share : undefined, end: collaborating && hostDocId && !ending ? end : undefined };
}
