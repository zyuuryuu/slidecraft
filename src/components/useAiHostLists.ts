/**
 * useAiHostLists.ts — ADR-0042 D2-D4: 協働ホストから読む 2 つの一覧（AI の変更・依頼メモ）と、その操作。
 * App が 1 つだけ持ち、✨ AI パネルとサムネイル一覧の印（#862）に渡す。パネルを閉じていても読む。
 *
 * 読み直しの合図は `refreshKey`（App の deck — ホストの変更は GUI の deck に映るので、deck が変われば一覧も変わりうる）と、
 * 接続中の 5 秒ごとの読み直し（AI がメモを完了にしても deck は変わらないため）。
 * 読み直しても中身が同じなら前の配列のまま返す（App ごと描き直さないため）。
 * 共有していない（手元の）資料・未接続では空（hostDocId が無い）。読んだ結果は文書 id と一緒に持ち、別のタブの一覧は見せない。読めなかったときは error に理由を入れる（黙って空にしない）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { HubChange, HubMemo } from "./ai-hub-view";

export type CallHost = <T>(name: string, args: Record<string, unknown>) => Promise<T>;

export interface AiHostLists {
  changes: HubChange[];
  memos: HubMemo[];
  error: string | null;
  refresh: () => void;
  revert: (target: { changeId: string } | { batchId: string }) => Promise<{ ok: boolean; reason?: string }>;
  detail: (changeId: string) => Promise<Array<{ beforeMd: string; afterMd: string }>>;
  addMemo: (index: number, text: string) => Promise<boolean>;
  removeMemo: (memoId: string) => Promise<void>;
}

const POLL_MS = 5000;
interface Loaded { docId: string | undefined; changes: HubChange[]; memos: HubMemo[] }
const NOTHING: Loaded = { docId: undefined, changes: [], memos: [] };
/** 中身が同じなら前の参照を保つ。 */
const keep = <T,>(prev: T, next: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useAiHostLists(callHost: CallHost, hostDocId: string | undefined, enabled: boolean, refreshKey: unknown): AiHostLists {
  const [loaded, setLoaded] = useState<Loaded>(NOTHING);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    const my = ++seq.current;
    if (!enabled || !hostDocId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: a local tab / disconnect empties the lists
      setLoaded(NOTHING);
      setError(null);
      return;
    }
    void (async () => {
      try {
        const [c, m] = await Promise.all([
          callHost<{ changes: HubChange[] }>("list_ai_changes", { docId: hostDocId }),
          callHost<{ memos: HubMemo[] }>("list_request_memos", { docId: hostDocId, includeResolved: true }),
        ]);
        if (my !== seq.current) return; // a newer read superseded this one
        setLoaded((prev) => keep(prev, { docId: hostDocId, changes: c.changes ?? [], memos: m.memos ?? [] }));
        setError(null);
      } catch (e) {
        if (my === seq.current) setError(msg(e));
      }
    })();
  }, [callHost, hostDocId, enabled, refreshKey, tick]);

  // An AI resolving a memo changes no deck (no refreshKey change) → a slow poll keeps the memo list and the thumbnail badges honest.
  useEffect(() => {
    if (!enabled || !hostDocId) return;
    const id = setInterval(() => setTick((n) => n + 1), POLL_MS);
    return () => clearInterval(id);
  }, [enabled, hostDocId]);

  const revert = useCallback(
    async (target: { changeId: string } | { batchId: string }) => {
      try {
        const r = await callHost<{ ok: boolean; reason?: string }>("revert_ai_change", target);
        refresh();
        return r;
      } catch (e) {
        return { ok: false, reason: msg(e) };
      }
    },
    [callHost, refresh],
  );

  const detail = useCallback(
    async (changeId: string) => (await callHost<{ slides?: Array<{ beforeMd: string; afterMd: string }> }>("get_ai_change", { changeId })).slides ?? [],
    [callHost],
  );

  const addMemo = useCallback(
    async (index: number, text: string) => {
      if (!hostDocId) return false;
      try {
        await callHost("add_request_memo", { docId: hostDocId, index, text });
        refresh();
        return true;
      } catch (e) {
        setError(msg(e));
        return false;
      }
    },
    [callHost, hostDocId, refresh],
  );

  const removeMemo = useCallback(
    async (memoId: string) => {
      try {
        await callHost("remove_request_memo", { memoId });
      } catch (e) {
        setError(msg(e));
      }
      refresh();
    },
    [callHost, refresh],
  );

  // A tab switch renders before the effect above re-reads: never show the previous doc's lists on this one.
  const { changes, memos } = enabled && hostDocId && loaded.docId === hostDocId ? loaded : NOTHING;
  return { changes, memos, error, refresh, revert, detail, addMemo, removeMemo };
}
