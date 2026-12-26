/**
 * focus-tools.ts — #847（ADR-0042 D3「選択の共有」）: GUI が選択を報告する口（report_focus・collab-gui 専用）と、
 * AI がそれを読む口（get_user_focus・協働のみ）。AI アプリで「このスライドを直して」が通じるようにする。
 * 状態と見せ方は host-focus.ts（純粋）。store の無いホスト（配線を飛ばした呼び出し側）は never-silent に
 * host-mode-required で断る（register_templates のレジストリ無しと同じ流儀）。
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { DocRegistry } from "./host-core";
import { describeFocus, type FocusStore } from "./host-focus";
import { registerMemoTools } from "./memo-tools";
import { registerChangeTools } from "./change-tools";
import { registerSharingTools } from "./sharing-tools";
import { defaultDocId, type HostContext } from "./host-core";
import { GuardError } from "./guard-errors";
import { run } from "./tool-result";

/** ADR-0042 D3/D4 の口をまとめて登録する（選択の共有 #847・依頼メモ #862・AI の変更一覧 D4 — server.ts を 400 行に収めるため 1 行で呼ぶ）。 */
export function registerFocusTools(tool: McpServer["registerTool"], host: HostContext): void {
  const store = (): FocusStore => {
    if (!host.focus || !host.registry) throw new GuardError("この接続には選択の共有がありません（協働ホストでのみ使えます）。", "host-mode-required");
    return host.focus;
  };
  tool(
    "report_focus",
    { description: "（GUI 専用）見ている文書と選択スライド（先頭＝フォーカス）", inputSchema: { docId: z.string().nullable(), indices: z.array(z.number()) } },
    (a) =>
      run(() => {
        store().report(a.docId, a.indices);
        return { ok: true as const };
      }),
  );
  tool(
    "get_user_focus",
    { description: "利用者が GUI で見ている文書と選んでいるスライド（0-based indices・primaryIndex）。「このスライド」と言われたらまずこれ。docId を各ツールに渡す" },
    () => run(() => describeFocus(store().get(), host.registry as DocRegistry, !!host.sharedOnly)),
  );
  registerMemoTools(tool, { ...host, defaultDoc: (extra) => defaultDocId(host, extra) });
  registerChangeTools(tool, host);
  registerSharingTools(tool, host);
}
