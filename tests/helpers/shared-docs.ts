/**
 * shared-docs.ts — #1008 段階 2（ADR-0047 D2）: 協働ホストのテストで、資料の 2 つの呼び名を扱う。GUI は本当の docId、
 * AI は許可のハンドル（返り値の docId）で同じ資料を指すので、両方の接続を使うテストはこの 2 つを取り違えないようにする。
 */
import type { CollabHost } from "../../src/mcp/host";
import type { DocRegistry } from "../../src/mcp/host-core";
import { ApprovalBook } from "../../src/mcp/host-approval";
import { HostSharing } from "../../src/mcp/host-sharing";
import type { CollabClient } from "../../src/ipc/collab-client";

/** いちばん新しい資料の、GUI から見た docId。 */
export function hostDocId(host: Pick<CollabHost, "registry">): string {
  const d = host.registry.list().at(-1);
  if (!d) throw new Error("no document on the host");
  return d.docId;
}

/** GUI の資料を「AI に共有」で渡す（共有コード → request_document）。返り値は AI が使う docId。 */
export async function shareWithAi(gui: CollabClient, ai: CollabClient, docId: string): Promise<string> {
  const { code } = await gui.callTool<{ code: string }>("create_share_code", { docId });
  return (await ai.callTool<{ docId: string }>("request_document", { shareCode: code })).docId;
}

/** 協働ホストを立てずに、AI 接続 1 本ぶんの資料の見え方（許可した資料だけ）と、その許可の口を作る。 */
export function aiSide(registry: DocRegistry, waitMs = 50) {
  const book = new ApprovalBook();
  const sharing = new HostSharing({ registry, book: () => book, waitMs, onChange: () => {} });
  return { sharing, ...sharing.forConnection(() => "ai-conn") };
}
