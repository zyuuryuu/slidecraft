/**
 * sharing-tools.ts — #1008 stage 2 (ADR-0047 D2/D5): the tools around "which AI may use which document".
 *  - `request_document` (collab AI): get a document the human has — with the share code they pasted, or by asking.
 *  - the rest is GUI only, so no AI can answer for the human: answer a request, make a share code, take a permission back,
 *    and end sharing one document (#1012).
 *
 * end_document_sharing: the document's final content and its removal are one step from the GUI's view. The .scft is built
 * first and handed over only if no change landed meanwhile (rev unchanged), so an AI's last edit is either in the returned
 * file or refused with `document-not-shared` — never lost in between.
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { DocEntry, HostContext } from "./host-core";
import type { SharingPort } from "./host-sharing";
import { GuardError } from "./guard-errors";
import { saveProjectBytes } from "./session";
import { run } from "./tool-result";

type SharingHost = Pick<HostContext, "registry" | "notifyClosed" | "sharing" | "requestDocument">;

export function registerSharingTools(tool: McpServer["registerTool"], host: SharingHost, contractOf: (e: DocEntry) => object | undefined): void {
  const hostOnly = (): GuardError => new GuardError("この接続には資料の共有がありません（協働ホストでのみ使えます）。", "host-mode-required");
  const port = (): SharingPort => {
    if (!host.sharing) throw hostOnly();
    return host.sharing;
  };

  tool(
    "request_document",
    {
      description: "利用者が SlideCraft で開いている資料を使う許可をもらい、docId を得る。利用者の文に共有コードがあれば shareCode に渡す（すぐ使える）。無ければ画面で利用者が資料を選ぶ。自分で作った資料には要らない",
      inputSchema: { shareCode: z.string().optional(), reason: z.string().optional().describe("何をするか一言（画面に出る）"), requestId: z.string().optional().describe("document-request-pending の続き") },
    },
    (a) =>
      run(async () => {
        if (!host.requestDocument) throw hostOnly();
        const e = await host.requestDocument(a);
        const contract = contractOf(e);
        return { docId: e.docId, title: e.title, slideCount: e.session.deck?.slides.length ?? 0, rev: e.rev, ...(contract ? { contract } : {}) };
      }),
  );
  tool(
    "decide_document_request",
    { description: "（GUI 専用）AI からの依頼に、渡す資料（docId）か、渡さない（null）を答える", inputSchema: { requestId: z.string(), docId: z.string().nullable() } },
    (a) => run(() => ({ ok: port().decide(a.requestId, a.docId) })),
  );
  tool(
    "create_share_code",
    { description: "（GUI 専用）この資料の共有コード（1 回限り・10 分）を作る", inputSchema: { docId: z.string() } },
    (a) => run(() => ({ ok: true as const, ...port().createCode(a.docId) })),
  );
  tool(
    "revoke_document_permission",
    { description: "（GUI 専用）資料の許可を 1 件取り消す", inputSchema: { permissionId: z.string() } },
    (a) => run(() => ({ ok: port().revoke(a.permissionId) })),
  );
  tool(
    "end_document_sharing",
    {
      description: "（GUI 専用）共有を終え、最後の内容（.scft）を返す。ifUnused＝使える AI がいないときだけ",
      inputSchema: { docId: z.string(), ifUnused: z.boolean().optional() },
    },
    ({ docId, ifUnused }) =>
      run(async () => {
        for (;;) {
          const entry = host.registry.get(docId);
          const rev = entry.rev;
          const bytes = await saveProjectBytes(entry.session, false);
          if (entry.rev !== rev) continue; // an edit landed while the file was built → build it again
          if (ifUnused && port().inUse(docId)) return { ok: false as const, reason: "in-use" }; // shared again meanwhile
          host.registry.remove(docId);
          host.notifyClosed?.(docId);
          const { dirty } = entry.session; // #1033: did the AI app save this state?
          return { ok: true as const, docId, rev, templateRev: entry.templateRev, dirty, dataBase64: Buffer.from(bytes).toString("base64") };
        }
      }),
  );
}
