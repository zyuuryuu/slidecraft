/**
 * useCollabSharing.ts — ADR-0047 D2/D5 for the tabs: 「AI に共有」, answering an AI that asks for a document, and
 * 「この資料の共有を終える」. Giving a document to an AI always puts it on the host first (ensureShared). Only that document is
 * affected; the other tabs and the other AIs go on. Every failure is told (never silent).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import i18n from "../i18n";
import { deckTitle } from "../engine/md-serializer";
import type { Decision } from "../mcp/host-approval";
import type { useCollab } from "./useCollab";
import type { DocState } from "./useDocumentStore";

export interface CollabSharingArgs {
  collab: Pick<ReturnType<typeof useCollab>, "openOnHost" | "isOnHost" | "endSharingDoc" | "callHost" | "decide" | "decideDocument">;
  docs: DocState[];
  activeId: string;
  linkHostDoc: (id: string, hostDocId: string) => void;
  notify: (message: string) => void;
}

/** A document the human can give to an AI. */
export interface ShareableTab { id: string; title: string }
/** What the human hands over: the words to paste (or open) in the AI app. */
export interface ShareTicket { tabId: string; text: string; expiresAt: number }

export interface CollabSharing {
  /** The tab in front. */
  activeId: string;
  /** The tabs with a deck, the one in front first. */
  tabs: ShareableTab[];
  /** The document in front can be shared (it has a deck). */
  canShare: boolean;
  /** Make a share code for the document in front; undefined = it failed (told). */
  share: () => Promise<ShareTicket | undefined>;
  /** End sharing the document in front; undefined while it is ending or when it is not shared. */
  end: (() => Promise<void>) | undefined;
  /** Answer an AI that asked for a document: the tab to give, or null = no. */
  answer: (requestId: string, tabId: string | null) => Promise<void>;
  /** Answer an app that wants to connect; `tabId` = it may use that document too. */
  decideApp: (requestId: string, decision: Decision, tabId?: string) => Promise<void>;
  /** The title of a shared document, for the permission list. */
  titleOf: (hostDocId: string) => string;
}

/** How often to start over when the document keeps changing while it goes up. */
const SHARE_TRIES = 5;
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** What the human knows a tab by: its name, or the first slide's title while it has none. */
export function tabTitle(d: Pick<DocState, "title" | "history">): string {
  return d.title && d.title !== i18n.t("controller.untitledDoc") ? d.title : (deckTitle(d.history.present) ?? d.title);
}

export function useCollabSharing({ collab, docs, activeId, linkHostDoc, notify }: CollabSharingArgs): CollabSharing {
  const { openOnHost, isOnHost, endSharingDoc, callHost, decide, decideDocument } = collab;
  const [ending, setEnding] = useState<string | undefined>(undefined);
  const docsRef = useRef(docs);
  useEffect(() => { docsRef.current = docs; });
  const sharedRef = useRef(new Map<string, string>()); // tab → host doc, also before the link has rendered
  const busyRef = useRef(new Map<string, Promise<string>>()); // tab → being put on the host

  /** The tab's docId on the host, putting it there first if it is not. */
  const ensureShared = useCallback((tabId: string): Promise<string> => {
    const put = async (): Promise<string> => {
      const tab = () => docsRef.current.find((d) => d.id === tabId);
      const known = tab()?.hostDocId ?? sharedRef.current.get(tabId);
      if (known && isOnHost(known)) return known;
      for (let i = 0; i < SHARE_TRIES; i++) {
        const d = tab();
        const deck = d?.history.present;
        if (!d || !deck?.slides.length || !d.templateData) throw new Error(i18n.t("collab.nothingToShare"));
        // The tab stays editable while it goes up; if it changed meanwhile, start over with the new content.
        const same = () => tab()?.history.present === deck && tab()?.templateData === d.templateData;
        const hostDocId = await openOnHost({ deck, template: d.templateData, templateName: d.templateName }, same);
        if (!hostDocId) continue;
        sharedRef.current.set(tabId, hostDocId);
        linkHostDoc(tabId, hostDocId);
        return hostDocId;
      }
      throw new Error(i18n.t("collab.stillEditing"));
    };
    const running = busyRef.current.get(tabId) ?? put().finally(() => busyRef.current.delete(tabId));
    busyRef.current.set(tabId, running);
    return running;
  }, [openOnHost, isOnHost, linkHostDoc]);

  const share = useCallback(async () => {
    try {
      const docId = await ensureShared(activeId);
      const { code, expiresAt } = await callHost<{ code: string; expiresAt: number }>("create_share_code", { docId });
      const d = docsRef.current.find((x) => x.id === activeId);
      return { tabId: activeId, text: i18n.t("collab.shareText", { title: d ? tabTitle(d) : "", code }), expiresAt };
    } catch (e) {
      notify(i18n.t("collab.shareFailed", { reason: reasonOf(e) }));
      return undefined;
    }
  }, [activeId, ensureShared, callHost, notify]);

  const hostDocId = docs.find((d) => d.id === activeId)?.hostDocId;
  const endFront = useCallback(async () => {
    if (!hostDocId) return;
    setEnding(hostDocId);
    try {
      await endSharingDoc(hostDocId);
      notify(i18n.t("collab.sharingEnded"));
    } catch (e) {
      notify(i18n.t("collab.endSharingFailed", { reason: reasonOf(e) }));
    } finally {
      setEnding(undefined);
    }
  }, [hostDocId, endSharingDoc, notify]);

  const answer = useCallback(async (requestId: string, tabId: string | null) => {
    try {
      const ok = await decideDocument(requestId, tabId === null ? null : await ensureShared(tabId));
      if (!ok && tabId !== null) notify(i18n.t("collab.requestGone"));
    } catch (e) {
      notify(i18n.t("collab.shareFailed", { reason: reasonOf(e) }));
    }
  }, [decideDocument, ensureShared, notify]);

  const decideApp = useCallback(async (requestId: string, decision: Decision, tabId?: string) => {
    let docId: string | undefined;
    if (decision === "allow" && tabId !== undefined) {
      try {
        docId = await ensureShared(tabId);
      } catch (e) {
        notify(i18n.t("collab.shareFailed", { reason: reasonOf(e) })); // the app itself is still allowed; it can ask again
      }
    }
    await decide(requestId, decision, docId);
  }, [decide, ensureShared, notify]);

  const tabs = useMemo(() => {
    // Not while its manuscript is being typed: that deck is still a draft of what 「スライドにする」 will make.
    const own = docs.filter((d) => d.history.present?.slides.length && d.templateData && d.subMode === "edit");
    return [...own.filter((d) => d.id === activeId), ...own.filter((d) => d.id !== activeId)].map((d) => ({ id: d.id, title: tabTitle(d) }));
  }, [docs, activeId]);
  const titleOf = useCallback((id: string) => {
    const d = docs.find((x) => x.hostDocId === id);
    return d ? tabTitle(d) : "";
  }, [docs]);

  return { activeId, tabs, canShare: tabs[0]?.id === activeId, share, end: hostDocId && ending !== hostDocId ? endFront : undefined, answer, decideApp, titleOf };
}
