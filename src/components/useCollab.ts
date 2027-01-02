/**
 * useCollab.ts — the P2.4 React binding for GUI-hosted collaboration. #727 (ADR-0040 D1): the host starts WITH
 * the app (Rust spawns the sidecar off the core thread → {url,token,guiToken}); 停止 / 再開 stop and bring it
 * back for this launch. It connects a gui-role CollabProjection over the Tauri plugin-http fetch and mirrors the
 * host's truth into the active deck via setDeck(next,'commit') on every change, plus an approval channel
 * (collab-approvals.ts): waiting AI clients → the dialog; allowed pairs → the keychain (client-grants-store.ts).
 * The GUI's templates are loaded (collab-seed.ts) when an ALLOWED AI makes its first call (aiActive), and again when the
 * list changes after that (#1318). A document
 * reaches the host only when the human shares it (openOnHost), and comes back when sharing ends (endSharingDoc) — by the
 * human, or by itself once nobody can use it any more (ADR-0047 D2/D5).
 *
 * Desktop-only: collaboration needs the spawned sidecar, so `available` is false in a plain browser.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import i18n from "../i18n";
import { runningInTauri } from "../ipc/commands";
import { CollabProjection, type CollabStatus, type DocSummary, type FollowTarget } from "../ipc/collab-projection";
import { CollabApprovals, type ApprovalSnapshot } from "../ipc/collab-approvals";
import { loadClientGrants, addClientGrant, markClientGrantsClaimed, removeClientGrant, UnclaimedPairs } from "../ipc/client-grants-store";
import type { Decision, GrantView } from "../mcp/host-approval";
import { createTemplateFeed } from "./collab-seed";
import { putOnHost, readNow, readShared, takeBack, unusedDocs } from "./collab-sharing";
import type { SharedContent } from "./useDocumentStore";
import { releaseCollab } from "./collab-release";
import { collabGrantsRead } from "./collab-panel-view";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";
import type { MasterEntry } from "./useMasterRegistry";

export interface CollabInfo {
  url: string;
  /** the shared token (shown in the 協働 panel / host.json for AI clients) */
  token: string;
  /** #730: the GUI-only token — this webview's credential; never displayed or persisted */
  guiToken: string;
  hostJsonPath?: string;
}

async function tauriHttpFetch(): Promise<typeof fetch> {
  const mod = await import("@tauri-apps/plugin-http");
  return mod.fetch as unknown as typeof fetch;
}

/** 停止, and closing the window, wait at most this long for the host to hand over the shared documents. */
const HOST_WAIT_MS = 4000;

export interface UseCollabArgs {
  /** The host's deck → the tab that shows this doc. `isInitial` = the first pull after switching to it (replace the view
   *  WITHOUT an undo step); subsequent AI edits are undoable. */
  applyDeck: (deck: DeckIR | null, isInitial: boolean, docId: string) => void;
  /** The master registry (useMasterRegistry) — uploaded to the host (register_templates) so a
   *  connecting AI can list_templates / use_template. The bytes stay host-side; the AI selects by id. */
  masters: MasterEntry[];
  getMasterBytes: (id: string) => Promise<Uint8Array>;
  /** The AI made a doc (new_project) → a BACKGROUND tab, or the tab in front when that one is empty (#1034). */
  onNewHostDoc?: (docId: string, title: string, content: SharedContent) => void;
  /** The host's documents and what they are called now (#1303). */
  onHostTitles?: (docs: readonly DocSummary[]) => void;
  /** #1012: a doc is no longer shared → its tab becomes a local document. `content` = the final content (absent: the host is
   *  gone, the tab keeps what it shows). No docId = every doc. `unused` = it ended by itself. */
  onHostDocEnded?: (docId?: string, content?: SharedContent, unused?: boolean) => void;
  /** Send what the human has typed but not sent yet — called before a document is taken back. */
  flushEdits?: () => Promise<void>;
  /** #407: an AI edit's changed slides, after its deck was applied (useFollowAi jumps + flashes). */
  onFollow?: (f: FollowTarget) => void;
  /** #616: the host replaced a doc's template (AI augment/adjust_template) → set it on the tab mirroring that
   *  host doc. Omit → the projection does not pull templates (the GUI would keep the old one). */
  applyHostTemplate?: (hostDocId: string, template: TemplateData, templateName: string) => void;
}

export function useCollab(args: UseCollabArgs) {
  const available = runningInTauri();
  const [status, setStatus] = useState<CollabStatus>("idle");
  const [info, setInfo] = useState<CollabInfo | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  // #727: an allowed AI has started calling (= collaborating; App's edit lock) + the approval snapshot.
  const [aiActive, setAiActive] = useState(false);
  const [approvals, setApprovals] = useState<ApprovalSnapshot | undefined>(undefined);
  // #689 (review a): the allowed clients as known AFTER the keychain grants were handed to the host — undefined until
  // then (the channel's first snapshot comes before loadGrants, with grants [] — not "none allowed"). Kept across
  // 停止 / error / 再開, so the 協働 panel's 「接続の設定」 neither re-opens nor flickers (the keychain still holds them).
  const [grants, setGrants] = useState<GrantView[] | undefined>(undefined);
  const grantsLoadedRef = useRef(false);
  const chanRef = useRef<CollabApprovals | null>(null);
  const feedRef = useRef<ReturnType<typeof createTemplateFeed> | null>(null); // this host's template list
  const unclaimedRef = useRef(new UnclaimedPairs());

  const projRef = useRef<CollabProjection | null>(null);
  // A ref so start/stop keep a stable identity yet always read the latest arguments.
  const argsRef = useRef(args);
  // The host's docs that have (or are getting) a tab → the promise that settles once the tab is there.
  const tabsRef = useRef<Map<string, Promise<void>>>(new Map());
  const puttingRef = useRef(0); // open_project calls of OUR OWN in flight: their docs are not the AI's new ones
  const oursRef = useRef<Set<string>>(new Set()); // docs the human shared (not made by an AI) — unsaved.ts savedByHost
  const usedRef = useRef<Set<string>>(new Set()); // docs an AI could use at some point (collab-sharing.ts unusedDocs)
  const lastFocusRef = useRef<{ docId: string | null; indices: number[] } | null>(null); // #847: re-sent once connected
  // Synced from an EFFECT (not during render → satisfies react-hooks/refs); start/onDeck all run after commit.
  useEffect(() => { argsRef.current = args; });

  // #1318: templates imported / deleted while an AI is at work reach it too (the first list is sent by onAiActive).
  const { masters } = args;
  useEffect(() => { if (aiActive) void feedRef.current?.(masters); }, [aiActive, masters]);

  /** Nothing is on the host any more (it stopped or failed) → every shared tab goes on as a local document. */
  const [unseen, setUnseen] = useState<readonly string[]>([]); // #1011: shared docs changed since they were last in front
  const forgetHost = useCallback(() => {
    tabsRef.current.clear();
    oursRef.current.clear();
    usedRef.current.clear();
    argsRef.current.onHostDocEnded?.();
    setUnseen([]);
    setApprovals(undefined); // no channel to answer through → no stale dialog / band
    setAiActive(false);
  }, []);

  /** Take a document back with its final content (its tab is unlocked by onHostDocEnded). Throws with the host's reason —
   *  then it is still shared. `ifUnused`: only when nobody can use it; the host decides. */
  const endSharingDoc = useCallback(async (docId: string, ifUnused = false): Promise<void> => {
    const proj = projRef.current;
    if (!proj) throw new Error(i18n.t("collab.notConnected"));
    await tabsRef.current.get(docId); // an AI may give its new deck back before the tab is even there
    await argsRef.current.flushEdits?.();
    const content = await takeBack((n, a) => proj.callTool(n, a), docId, ifUnused, oursRef.current.has(docId));
    if (!content) return;
    tabsRef.current.delete(docId);
    oursRef.current.delete(docId);
    usedRef.current.delete(docId);
    argsRef.current.onHostDocEnded?.(docId, content, ifUnused);
  }, []);

  const start = useCallback(async () => {
    if (!available || projRef.current) return;
    setError(undefined);
    setStatus("connecting");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const ci = await invoke<CollabInfo>("start_collab");
      setInfo(ci);
      const fetch = await tauriHttpFetch();
      const proj = new CollabProjection({
        url: ci.url,
        guiToken: ci.guiToken,
        fetch,
        // pollMs defaults on → the reliable floor if the SSE push stream doesn't deliver over plugin-http.
        onDeck: (p) => argsRef.current.applyDeck(p.deck, p.isInitial, p.docId),
        onFollow: (f) => argsRef.current.onFollow?.(f),
        // #616: an AI template swap (augment/adjust_template) → that host doc's tab gets the new template.
        onTemplate: (t) => argsRef.current.applyHostTemplate?.(t.docId, t.template, t.templateName),
        onStatus: (s, detail) => {
          setStatus(s);
          if (s === "error") {
            setError(detail);
            grantsLoadedRef.current = false; // the last known grants stay (#689 review a)
            // The projection tore itself down → release the approval channel WITH it, so 再開 starts clean
            // (start() checks projRef only; an orphaned channel would keep polling the host).
            void releaseCollab(projRef, chanRef);
            forgetHost();
          }
        },
        onDocs: (docs: DocSummary[]) => {
          const moved = docs.filter((d) => d.unseen).map((d) => d.docId);
          argsRef.current.onHostTitles?.(docs);
          setUnseen((was) => (was.join() === moved.join() ? was : moved));
          // Surface AI-created docs as tabs. While the GUI itself is putting one up, a new doc may be that one → the next
          // list (poll) picks the rest up. Registered BEFORE the async read, so a burst of lists opens one tab.
          if (puttingRef.current > 0) return;
          for (const d of docs) {
            if (tabsRef.current.has(d.docId)) continue;
            usedRef.current.add(d.docId); // its maker had a permission from the start
            const opened = proj
              .callTool<{ dataBase64: string }>("save_project", { docId: d.docId })
              .then((r) => readShared(r.dataBase64))
              .then((c) => argsRef.current.onNewHostDoc?.(d.docId, d.title, c))
              .catch(() => {}); // the host is gone, or the doc cannot be read here: it stays on the host for its AI
            tabsRef.current.set(d.docId, opened);
          }
        },
      });
      projRef.current = proj;
      proj.setTargetDoc(null); // no tab shows a host doc yet, and none may adopt one by itself (#1034)
      await proj.start();
      // The initial reconcile can fail WITHOUT throwing (onStatus "error" already released everything) → stop here,
      // or the channel below would be orphaned (projRef is empty, so nothing would ever stop it).
      if (projRef.current !== proj) return;
      const focus = lastFocusRef.current; // #847: a selection made before the host was up
      if (focus) void proj.callTool("report_focus", focus).catch(() => {});
      // #727: the approval channel. Seed on the first ALLOWED AI call (the host holds that call until report_seed).
      const chan = new CollabApprovals({
        url: ci.url,
        guiToken: ci.guiToken,
        fetch,
        onView: (v) => {
          setApprovals(v);
          const fetched = unclaimedRef.current.settle(v.grants); // #1007: from now on only a proof passes for these
          if (fetched.length) void markClientGrantsClaimed(fetched).catch(() => {});
          if (grantsLoadedRef.current) setGrants(v.grants);
          for (const id of v.sharing ? unusedDocs(usedRef.current, v.sharing) : []) {
            usedRef.current.delete(id); // once; a failure puts it back for the next view
            void endSharingDoc(id, true).catch(() => usedRef.current.add(id));
          }
        },
        onAiActive: () => {
          setAiActive(true);
          const feed = createTemplateFeed({ callTool: (n, a) => proj.callTool(n, a), getMasterBytes: (id) => argsRef.current.getMasterBytes(id) });
          feedRef.current = feed;
          void feed(argsRef.current.masters).then(() => chan.reportSeed("done")).catch(() => {});
        },
      });
      chanRef.current = chan;
      await chan.start();
      if (chanRef.current !== chan) {
        await chan.stop(); // released (error / 停止) while it was connecting
        return;
      }
      // "I will seed on demand" FIRST (before any AI can be allowed), then the allowed pairs from the keychain → the
      // host over the GUI port (never argv, D3-8).
      await chan.reportSeed("pending");
      const stored = await loadClientGrants().catch(() => []);
      unclaimedRef.current.watch(stored);
      await chan.loadGrants(stored).catch(() => {});
      if (chanRef.current !== chan) return; // released while loading → keep the grants we knew
      grantsLoadedRef.current = true;
      // loadGrants does announce the loaded grants (ApprovalBook.loadGrants → onChange → clientApprovalsChanged),
      // but that push may arrive before grantsLoadedRef is set and be dropped → pull them once more now.
      await chan.refresh().catch(() => {});
    } catch (e) {
      setStatus("error");
      setError(e instanceof Error ? e.message : String(e));
      grantsLoadedRef.current = false;
      await releaseCollab(projRef, chanRef);
      forgetHost();
    }
  }, [available, endSharingDoc, forgetHost]);

  /** Put a document on the host for sharing; returns its docId there. Throws with the host's reason. `keep` (sync, right
   *  after) says whether the tab still holds that content; false = it is dropped again and undefined is returned. */
  const openOnHost = useCallback(async (doc: SharedContent, keep: () => boolean): Promise<string | undefined> => {
    const proj = projRef.current;
    if (!proj) throw new Error(i18n.t("collab.notConnected"));
    puttingRef.current += 1;
    try {
      const docId = await putOnHost((n, a) => proj.callTool(n, a), doc);
      if (!keep()) {
        await takeBack((n, a) => proj.callTool(n, a), docId);
        return undefined;
      }
      tabsRef.current.set(docId, Promise.resolve()); // it has a tab already
      oursRef.current.add(docId);
      proj.holdsShared(docId);
      return docId;
    } finally {
      puttingRef.current -= 1;
    }
  }, []);
  const isOnHost = useCallback((docId: string): boolean => tabsRef.current.has(docId), []);

  const stop = useCallback(async () => {
    grantsLoadedRef.current = false; // a later 再開 re-loads them; until then the last known grants stay
    // Take every document back first: a tab in the background may not show the AI's latest changes yet. Bounded, so a host
    // that no longer answers cannot hold 停止 up.
    const all = Promise.all([...tabsRef.current.keys()].map((id) => endSharingDoc(id).catch(() => {})));
    await Promise.race([all, new Promise((r) => setTimeout(r, HOST_WAIT_MS))]);
    await releaseCollab(projRef, chanRef);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("stop_collab");
    } catch {
      /* ignore */
    }
    setStatus("idle");
    setInfo(undefined);
    forgetHost();
  }, [endSharingDoc, forgetHost]);

  // P2.5 round-trip: per-slide human edits + Undo/Redo go through the projection to the host (the
  // single truth). Stable identities (projRef is read at call time); no-op shape when disconnected.
  const sendSlideMarkdown = useCallback(
    (index: number, markdown: string, hostDocId?: string) => projRef.current?.sendSlideMarkdown(index, markdown, hostDocId) ?? Promise.resolve({ ok: false as const, message: i18n.t("collab.notConnected") }),
    [],
  );
  const serverUndo = useCallback(() => projRef.current?.serverUndo() ?? Promise.resolve({ ok: false as const, reason: i18n.t("collab.notConnected") }), []);
  const serverRedo = useCallback(() => projRef.current?.serverRedo() ?? Promise.resolve({ ok: false as const, reason: i18n.t("collab.notConnected") }), []);
  // Point the projection's mirror at a specific host doc — called when the user switches tabs so the
  // GUI live-mirrors THAT doc. `null` = the active tab is local (no host doc) → the projection pauses
  // (never clobbers the local tab). No-op when disconnected (projRef is null).
  const setActiveHostDoc = useCallback((docId: string | null) => projRef.current?.setTargetDoc(docId), []);
  // #847 (ADR-0042 D3): tell the host what the human is looking at, so the AI app can resolve "this slide".
  // Best-effort (a lost report only means the AI asks which slide); the last one is re-sent once connected.
  const reportFocus = useCallback((docId: string | null, indices: number[]) => {
    lastFocusRef.current = { docId, indices };
    void projRef.current?.callTool("report_focus", { docId, indices }).catch(() => {});
  }, []);
  // ADR-0042 D2-D4: the ✨ AI panel reads/changes host state over the GUI's own connection (AI change list, request
  // memos). Rejects when not connected — the caller shows the panel's own empty/failed state (never silent).
  const callHost = useCallback(<T,>(name: string, args: Record<string, unknown>): Promise<T> => {
    const proj = projRef.current;
    return proj ? proj.callTool<T>(name, args) : Promise.reject(new Error(i18n.t("collab.notConnected")));
  }, []);

  /** #1033: a shared document as the host has it now, for the question before closing — its tab may be behind (only the tab
   *  in front is kept up to date). Rejects when the host does not answer in time. */
  const readHostDoc = useCallback(async (docId: string): Promise<SharedContent> => {
    const proj = projRef.current;
    if (!proj) throw new Error(i18n.t("collab.notConnected"));
    const read = (async () => {
      await argsRef.current.flushEdits?.();
      return readNow((n, a) => proj.callTool(n, a), docId, oursRef.current.has(docId));
    })();
    return Promise.race([read, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), HOST_WAIT_MS))]);
  }, []);

  // #727 (D3): answer a waiting client. An allowed stdio adapter's grant goes to the keychain (a failure is told:
  // that client is simply asked again next launch). Revoke = the host voids the secret + the keychain forgets it.
  const [grantsUnsaved, setGrantsUnsaved] = useState(false);
  const decide = useCallback(async (requestId: string, decision: Decision, docId?: string) => {
    const grant = await chanRef.current?.decide(requestId, decision, docId).catch(() => undefined);
    if (!grant) return;
    await addClientGrant(grant).then(() => setGrantsUnsaved(false), () => setGrantsUnsaved(true));
    unclaimedRef.current.watch([grant]); // after the save, or a mark made meanwhile would be overwritten
    await chanRef.current?.refresh().catch(() => {}); // the app may have fetched its secret already
  }, []);
  /** An AI asked for a document: which one (its host docId), or null = no. False = nobody waits for the answer any more. */
  const decideDocument = useCallback(async (requestId: string, docId: string | null) => (await chanRef.current?.decideDocument(requestId, docId)) ?? false, []);
  const revokeDocument = useCallback(async (permissionId: string) => chanRef.current?.revokeDocument(permissionId).catch(() => {}), []);
  const dismissGrantsUnsaved = useCallback(() => setGrantsUnsaved(false), []);
  const revoke = useCallback(async (key: string) => {
    const chan = chanRef.current;
    if (!chan) return;
    const g = (await chan.refresh().catch(() => undefined))?.grants.find((x) => x.key === key);
    if (g?.clientId) await removeClientGrant({ name: g.name, version: g.version, clientId: g.clientId }).catch(() => {});
    await chan.revoke(key).catch(() => {});
  }, []);

  // ADR-0040 D1: the host starts with the app — never blocking it (Rust spawns off the core thread) and never
  // a modal on failure (the 協働 panel's status line says it). 停止 lasts for this launch only.
  // Deferred to a timer so it runs after the first paint (the app's start is never held up by the sidecar).
  useEffect(() => {
    if (!available) return;
    const id = setTimeout(() => void start(), 0);
    return () => clearTimeout(id);
  }, [available, start]);

  // Tear down the projection + approval channel on unmount / Vite HMR so dev reloads don't accumulate zombie
  // pollers. (Production App never unmounts; this is dev-loop hygiene.)
  useEffect(() => () => void releaseCollab(projRef, chanRef), []);

  return {
    available,
    status,
    url: info?.url,
    token: info?.token,
    hostJsonPath: info?.hostJsonPath,
    error,
    start,
    stop,
    aiActive,
    approvals,
    unseen,
    grants,
    grantsRead: collabGrantsRead({ status, grants }),
    grantsUnsaved,
    dismissGrantsUnsaved,
    decide,
    revoke,
    sendSlideMarkdown,
    serverUndo,
    serverRedo,
    setActiveHostDoc,
    reportFocus,
    callHost,
    openOnHost,
    isOnHost,
    endSharingDoc,
    decideDocument,
    revokeDocument,
    readHostDoc,
  };
}
