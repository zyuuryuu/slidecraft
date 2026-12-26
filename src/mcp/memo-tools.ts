/**
 * memo-tools.ts — #862（ADR-0042 D3「依頼メモ」）: 利用者がスライドに付けた AI 宛てのメモを、AI アプリが一覧で読んで
 * 片付ける。GUI 専用の口（add/remove_request_memo）と協働の口（list/resolve_request_memo）。
 *
 * AI はメモを完了にできるが、本文の書き換え・削除はできない（メモは利用者の言葉）。AI 接続（sharedOnly）には、
 * 共有していない文書のメモを見せない（private-by-default）— 完了にしようとしても memo-not-found と同じに断る
 * （存在を漏らさない）。状態と位置の写し直しは host-memos.ts（純粋）、写し直しの呼び出しは host.ts の onMutated。
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { DocRegistry } from "./host-core";
import type { MemoStore, RequestMemo } from "./host-memos";
import { GuardError } from "./guard-errors";
import { run } from "./tool-result";

interface MemoHost {
  memos?: MemoStore;
  registry?: DocRegistry;
  sharedOnly?: boolean;
  /** #1009: the document of a call that names none (host-core.defaultDocId) — an AI never gets another deck's memos mixed in. */
  defaultDoc?: (extra: unknown) => string;
}

const LIST_HINT_OPEN = "open のメモが利用者からの依頼です。slideIndex のスライドを直したら resolve_request_memo で完了にしてください（何をしたかを resolution に一言）。slideIndex:null は位置不明（slideTitle は元のタイトル）なので、どのスライドか利用者に確かめてください。";
const LIST_HINT_NONE = "依頼メモはありません。";

export function registerMemoTools(tool: McpServer["registerTool"], host: MemoHost): void {
  const ctx = (): { memos: MemoStore; registry: DocRegistry } => {
    if (!host.memos || !host.registry) throw new GuardError("この接続には依頼メモがありません（協働ホストでのみ使えます）。", "host-mode-required");
    return { memos: host.memos, registry: host.registry };
  };
  /** この接続から見えるか: 開いている文書で、AI 接続なら共有済みのものだけ。 */
  const visible = (registry: DocRegistry, m: RequestMemo): boolean => registry.has(m.docId) && (!host.sharedOnly || registry.get(m.docId).shared);
  const view = (registry: DocRegistry, m: RequestMemo) => ({ ...m, docTitle: registry.get(m.docId).title });

  tool(
    "add_request_memo",
    { description: "（GUI 専用）スライドに AI 宛ての依頼メモを付ける", inputSchema: { docId: z.string(), index: z.number().int(), text: z.string() } },
    (a) =>
      run(() => {
        const { memos, registry } = ctx();
        const slides = registry.get(a.docId).session.deck?.slides ?? [];
        return { ok: true as const, memo: view(registry, memos.add(a.docId, slides, a.index, a.text)) };
      }),
  );
  tool(
    "remove_request_memo",
    { description: "（GUI 専用）依頼メモを消す", inputSchema: { memoId: z.string() } },
    (a) => run(() => ({ ok: true as const, removed: ctx().memos.remove(a.memoId) })),
  );
  tool(
    "list_request_memos",
    {
      description: "利用者がスライドに付けた AI 宛ての依頼メモ（既定 open のみ）。作業の前に確認し、片付けたら resolve_request_memo",
      inputSchema: { docId: z.string().optional(), includeResolved: z.boolean().optional() },
    },
    (a, extra) =>
      run(() => {
        const { memos, registry } = ctx();
        const several = host.sharedOnly && registry.list({ sharedOnly: true }).length > 1;
        const all = memos.list(a.docId ?? (several ? host.defaultDoc?.(extra) : undefined)).filter((m) => visible(registry, m));
        const shown = a.includeResolved ? all : all.filter((m) => m.status === "open");
        const open = all.filter((m) => m.status === "open").length;
        return { ok: true as const, memos: shown.map((m) => view(registry, m)), openCount: open, hint: open ? LIST_HINT_OPEN : LIST_HINT_NONE };
      }),
  );
  tool(
    "resolve_request_memo",
    { description: "依頼メモを完了にする（本文は変えない）。resolution に何をしたかを一言", inputSchema: { memoId: z.string(), resolution: z.string().optional() } },
    (a) =>
      run(() => {
        const { memos, registry } = ctx();
        const m = memos.get(a.memoId);
        if (!m || !visible(registry, m)) return { ok: false as const, reason: "memo-not-found" as const };
        const r = memos.resolve(a.memoId, a.resolution);
        return r.ok ? { ok: true as const, memo: view(registry, r.memo) } : r;
      }),
  );
}
