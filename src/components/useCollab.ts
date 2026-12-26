/**
 * useCollab.ts — the P2.4 React binding for GUI-hosted collaboration. #727 (ADR-0040 D1): the host starts WITH
 * the app (Rust spawns the sidecar off the core thread → {url,token,guiToken}); 停止 / 再開 stop and bring it
 * back for this launch. It connects a gui-role CollabProjection over the Tauri plugin-http fetch and mirrors the
 * host's truth into the active deck via setDeck(next,'commit') on every change, plus an approval channel
 * (collab-approvals.ts): waiting AI clients → the dialog; allowed pairs → the keychain (client-grants-store.ts).
 * The GUI's deck + templates are SEEDED (collab-seed.ts) when an ALLOWED AI makes its first call (aiActive) —
 * that is also when `aiActive` turns on and App locks structural edits (collab-lock.ts).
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
import { seedHost } from "./collab-seed";
import { endSharing, goneDocs, startSharing, type DocContent } from "./collab-sharing";
import type { DocAi } from "./useTabAi";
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

const STOP_WAIT_MS = 4000;

export interface UseCollabArgs {
  /** Apply a host deck into the active document. App wires this to setDeck(deck, isInitial ?
   *  'silent' : 'commit') — a freshly-adopted/seeded doc replaces the view WITHOUT an undo step;
   *  subsequent AI edits are undoable. */
  applyDeck: (deck: DeckIR | null, isInitial: boolean, docId: string) => void;
  /** The current local deck + its template — seeded (as exact .scft bytes) to the host on
   *  開始 so an AI has something to edit, without a lossy markdown round-trip. */
  deck: DeckIR | null;
  templateData: TemplateData | null;
  templateName: string;
  /** The master registry (useMasterRegistry) — uploaded to the host on 開始 (register_templates) so a
   *  connecting AI can list_templates / use_template. The bytes stay host-side; the AI selects by id. */
  masters: MasterEntry[];
  getMasterBytes: (id: string) => Promise<Uint8Array>;
  /** The SEEDED doc's host id (from open_project). App links the tab that was active on 開始 to it, so
   *  switching back to that tab re-targets the projection at the seed. */
  onSeedDoc?: (docId: string) => void;
  /** A NEW host doc appeared (the AI ran new_project). App opens it as a BACKGROUND tab — mode (b):
   *  a tab shows up but the view doesn't switch. `dataBase64` is the full .scft (deck+template). */
  onNewHostDoc?: (docId: string, title: string, dataBase64: string) => void | Promise<void>;
  /** #1012: a host doc is no longer shared → its tab becomes a local document. `content` = the final content (absent
   *  when the host could not hand it over: the AI closed the doc, or the host is gone → the tab keeps what it shows). */
  onHostDocEnded?: (docId: string, content?: DocContent) => void;
  /** #407: an AI edit's changed slides, after its deck was applied (useFollowAi jumps + flashes). */
  onFollow?: (f: FollowTarget) => void;
  /** #616: the host replaced a doc's template (AI augment/adjust_template) → set it on the tab mirroring that
   *  host doc. Omit → the projection does not pull templates (the GUI would keep the old one). */
  applyHostTemplate?: (hostDocId: string, template: TemplateData, templateName: string) => void;
}

export function useCollab({ applyDeck, deck, templateData, templateName, masters, getMasterBytes, onSeedDoc, onNewHostDoc, onHostDocEnded, onFollow, applyHostTemplate }: UseCollabArgs) {
  const available = runningInTauri();
  const [status, setStatus] = useState<CollabStatus>("idle");
  const [info, setInfo] = useState<CollabInfo | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  // #727: an allowed AI has started calling (= collaborating; App's edit lock) + the approval snapshot.
  const [aiActive, setAiActive] = useState(false);
  // #774: the seed is being loaded (aiActive on, its host doc not yet linked to a tab) — App keeps the active tab locked.
  const [seedPending, setSeedPending] = useState(false);
  const [approvals, setApprovals] = useState<ApprovalSnapshot | undefined>(undefined);
  // #689 (review a): the allowed clients as known AFTER the keychain grants were handed to the host — undefined until
  // then (the channel's first snapshot comes before loadGrants, with grants [] — not "none allowed"). Kept across
  // 停止 / error / 再開, so the 協働 panel's 「接続の設定」 neither re-opens nor flickers (the keychain still holds them).
  const [grants, setGrants] = useState<GrantView[] | undefined>(undefined);
  const grantsLoadedRef = useRef(false);
  const chanRef = useRef<CollabApprovals | null>(null);
  const unclaimedRef = useRef(new UnclaimedPairs());
  // #1011: host docId → the AI that touched it last (the tabs show it).
  const [docAi, setDocAi] = useState<DocAi>({});

  // Refs so start/stop keep a stable identity yet always read the latest deck / template / apply fn.
  const projRef = useRef<CollabProjection | null>(null);
  const deckRef = useRef(deck);
  const templateRef = useRef(templateData);
  const nameRef = useRef(templateName);
  const applyRef = useRef(applyDeck);
  const mastersRef = useRef(masters);
  const getBytesRef = useRef(getMasterBytes);
  const onSeedDocRef = useRef(onSeedDoc);
  const onNewHostDocRef = useRef(onNewHostDoc);
  const onHostDocEndedRef = useRef(onHostDocEnded);
  const onFollowRef = useRef(onFollow);
  const applyTemplateRef = useRef(applyHostTemplate);
  // Collab multi-doc bookkeeping: which host docs we've already surfaced as tabs, the seeded doc, and
  // whether the seed is resolved (until then we don't classify docs — avoids a duplicate seed tab).
  const knownDocsRef = useRef<Set<string>>(new Set());
  const seedDocIdRef = useRef<string | undefined>(undefined);
  const seedReadyRef = useRef(false);
  const seenDocsRef = useRef<Set<string>>(new Set()); // the host docs of the last list (#1012: one that disappears unlinks its tab)
  const openingRef = useRef(0); // open_project calls of OUR OWN in flight (seed / share): their docs are not the AI's new ones
  const lastFocusRef = useRef<{ docId: string | null; indices: number[] } | null>(null); // #847: re-sent once connected
  // Sync the latest values into the refs from an EFFECT (not during render → satisfies
  // react-hooks/refs). start()/seed/onDeck all run after commit, so an effect is timely enough.
  useEffect(() => {
    deckRef.current = deck;
    templateRef.current = templateData;
    nameRef.current = templateName;
    applyRef.current = applyDeck;
    mastersRef.current = masters;
    getBytesRef.current = getMasterBytes;
    onSeedDocRef.current = onSeedDoc;
    onNewHostDocRef.current = onNewHostDoc;
    onHostDocEndedRef.current = onHostDocEnded;
    onFollowRef.current = onFollow;
    applyTemplateRef.current = applyHostTemplate;
  });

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
        onDeck: (p) => applyRef.current(p.deck, p.isInitial, p.docId),
        onFollow: (f) => onFollowRef.current?.(f),
        // #616: an AI template swap (augment/adjust_template) → that host doc's tab gets the new template.
        onTemplate: (t) => applyTemplateRef.current?.(t.docId, t.template, t.templateName),
        onStatus: (s, detail) => {
          setStatus(s);
          if (s === "error") {
            setError(detail);
            grantsLoadedRef.current = false; // the last known grants stay (#689 review a)
            // The projection tore itself down → release the approval channel WITH it, so 再開 starts clean
            // (start() checks projRef only; an orphaned channel would keep polling the host).
            void releaseCollab(projRef, chanRef);
            setApprovals(undefined); // no channel to answer through → no stale dialog / band
            setAiActive(false);
            setSeedPending(false);
          }
        },
        onDocs: (docs: DocSummary[]) => {
          // Surface AI-created docs as tabs (mode b: background — no view switch). Wait until the
          // seed is resolved so the seeded doc isn't mistaken for a new one. Mark known BEFORE the
          // async save_project so a burst of onDocs doesn't open the same doc twice.
          for (const id of goneDocs(seenDocsRef.current, docs)) onHostDocEndedRef.current?.(id);
          seenDocsRef.current = new Set(docs.map((d) => d.docId));
          const ai: DocAi = Object.fromEntries(docs.flatMap((d) => (d.lastAi ? [[d.docId, d.lastAi]] : [])));
          setDocAi((prev) => (JSON.stringify(prev) === JSON.stringify(ai) ? prev : ai));
          if (!seedReadyRef.current || openingRef.current > 0) return; // the next list (poll) picks them up
          for (const d of docs) {
            if (d.docId === seedDocIdRef.current || knownDocsRef.current.has(d.docId)) continue;
            knownDocsRef.current.add(d.docId);
            projRef.current
              ?.callTool<{ dataBase64: string }>("save_project", { docId: d.docId })
              .then((r) => onNewHostDocRef.current?.(d.docId, d.title, r.dataBase64))
              .then(() => { if (!seenDocsRef.current.has(d.docId)) onHostDocEndedRef.current?.(d.docId); }) // closed while its tab opened
              .catch(() => {
                /* best-effort: the doc still exists host-side; a later reconnect can pick it up */
              });
          }
        },
      });
      projRef.current = proj;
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
        },
        onAiActive: () => {
          setAiActive(true);
          setSeedPending(true);
          void (async () => {
            openingRef.current += 1;
            const r = await seedHost({ callTool: (n, a) => proj.callTool(n, a), masters: mastersRef.current, getMasterBytes: getBytesRef.current, deck: deckRef.current, template: templateRef.current, templateName: nameRef.current });
            openingRef.current -= 1;
            // Link the tab that was active when the AI arrived to the seed's host doc, so switching back to it
            // re-targets the projection here (rather than stranding it on an AI doc).
            if (r.docId) {
              seedDocIdRef.current = r.docId;
              onSeedDocRef.current?.(r.docId);
            } else if (r.error) proj.setTargetDoc(null); // the tab in front is not on the host → no other deck may land in it
            seedReadyRef.current = true; // seed resolved (or none) → onDocs may now surface AI docs as tabs
            setSeedPending(false);
            await chan.reportSeed(r.error ? "failed" : "done", r.error).catch(() => {});
          })();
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
      setApprovals(undefined);
      setAiActive(false);
      setSeedPending(false);
    }
  }, [available]);

  // #1012: hand a document to the AI / take it back. Both throw with the host's reason.
  const shareDoc = useCallback(async (doc: DocContent): Promise<string> => {
    const proj = projRef.current;
    if (!proj) throw new Error(i18n.t("collab.notConnected"));
    openingRef.current += 1;
    try {
      const docId = await startSharing((n, a) => proj.callTool(n, a), doc);
      knownDocsRef.current.add(docId); // it has a tab already
      return docId;
    } finally {
      openingRef.current -= 1;
    }
  }, []);
  const endSharingDoc = useCallback(async (docId: string): Promise<void> => {
    const proj = projRef.current;
    if (!proj) throw new Error(i18n.t("collab.notConnected"));
    const mirrored = proj.mirrors(docId);
    if (mirrored) proj.setTargetDoc(null);
    try {
      const content = await endSharing((n, a) => proj.callTool(n, a), docId);
      seenDocsRef.current.delete(docId);
      onHostDocEndedRef.current?.(docId, content);
    } catch (e) {
      if (mirrored) proj.setTargetDoc(docId); // still shared → keep mirroring it
      throw e;
    }
  }, []);

  const stop = useCallback(async () => {
    grantsLoadedRef.current = false; // a later 再開 re-loads them; until then the last known grants stay
    // 停止 = every document is taken back with its final content (a tab in the background may not show the AI's latest
    // changes yet), then the host stops. Best effort and bounded: a host that no longer answers must not hold 停止 up.
    const shared = [...seenDocsRef.current];
    const all = Promise.all(shared.map((id) => endSharingDoc(id).catch(() => {})));
    await Promise.race([all, new Promise((r) => setTimeout(r, STOP_WAIT_MS))]);
    for (const id of seenDocsRef.current) onHostDocEndedRef.current?.(id);
    seenDocsRef.current.clear();
    setDocAi({});
    await releaseCollab(projRef, chanRef);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("stop_collab");
    } catch {
      /* ignore */
    }
    setStatus("idle");
    setInfo(undefined);
    setAiActive(false);
    setSeedPending(false);
    setApprovals(undefined);
    knownDocsRef.current.clear();
    seedDocIdRef.current = undefined;
    seedReadyRef.current = false;
  }, [endSharingDoc]);

  // P2.5 round-trip: per-slide human edits + Undo/Redo go through the projection to the host (the
  // single truth). Stable identities (projRef is read at call time); no-op shape when disconnected.
  const sendSlideMarkdown = useCallback(
    (index: number, markdown: string) => projRef.current?.sendSlideMarkdown(index, markdown) ?? Promise.resolve({ ok: false as const, message: i18n.t("collab.notConnected") }),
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

  // #727 (D3): answer a waiting client. An allowed stdio adapter's grant goes to the keychain (a failure is told:
  // that client is simply asked again next launch). Revoke = the host voids the secret + the keychain forgets it.
  const [grantsUnsaved, setGrantsUnsaved] = useState(false);
  const decide = useCallback(async (requestId: string, decision: Decision) => {
    const grant = await chanRef.current?.decide(requestId, decision).catch(() => undefined);
    if (!grant) return;
    await addClientGrant(grant).then(() => setGrantsUnsaved(false), () => setGrantsUnsaved(true));
    unclaimedRef.current.watch([grant]); // after the save, or a mark made meanwhile would be overwritten
    await chanRef.current?.refresh().catch(() => {}); // the app may have fetched its secret already
  }, []);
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
    seedPending,
    approvals,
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
    docAi,
    shareDoc,
    endSharingDoc,
  };
}
